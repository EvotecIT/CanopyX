using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Linq.Expressions;
using System.Reflection;

namespace CanopyX.Data;

/// <summary>Guards member chains through optional references, as a database does, so in-memory queries see missing values
/// instead of failing.</summary>
/// <remarks>
/// Only navigation is guarded: members reached from a record. Captured values, static members and the members of
/// <see cref="Nullable{T}"/> keep their C# meaning. A guarded chain ending in a value type becomes nullable ("lifted"). One rule
/// covers operators, indexes, calls and constructors: with a missing operand the result is missing. A null reference is a missing
/// operand where a member, index or method is used on it, and where the framework itself refuses it (<see cref="NullAnswer"/>).
/// A method that accepts null answers for itself, and a method of the host always gets the null. The body of a nested lambda gets
/// the type it was written for back.
/// </remarks>
internal sealed class NullSafeRewriter : ExpressionVisitor {
    private readonly ParameterExpression _row;
    internal NullSafeRewriter(ParameterExpression row) { _row = row; }

    /// <summary>Rewrites a mapped body; the result is nullable where a missing reference can make it missing.</summary>
    /// <remarks>Statements, which C# writes no expression for, stay as they are.</remarks>
    internal Expression Rewrite(Expression node) => node.NodeType is ExpressionType.Assign or ExpressionType.Block or ExpressionType.Dynamic or ExpressionType.Extension or
        ExpressionType.Goto or ExpressionType.Label or ExpressionType.RuntimeVariables or ExpressionType.Loop or ExpressionType.Switch or ExpressionType.Throw or ExpressionType.Try or
        >= ExpressionType.AddAssign and <= ExpressionType.PostDecrementAssign ? node : base.Visit(node)!;

    /// <summary>Rewrites an operand whose parent needs the original type.</summary>
    public override Expression? Visit(Expression? node) {
        if (node == null) return null;
        var result = Rewrite(node);
        if (result.Type == node.Type || node.Type == typeof(void)) return result;
        // A missing condition does not hold; a missing value anywhere else fails as the C# expression would.
        return node.Type == typeof(bool) ? Expression.Coalesce(result, Expression.Constant(false)) : Expression.Property(result, "Value");
    }

    protected override Expression VisitMember(MemberExpression node) {
        if (node.Expression == null || !Navigates(node.Expression)) return node;
        if (Nullable.GetUnderlyingType(node.Expression.Type) != null) {
            // The value of a missing value is missing; HasValue answers for itself.
            var nullable = Rewrite(node.Expression);
            return node.Member.Name == "Value" ? nullable : Expression.MakeMemberAccess(nullable, node.Member);
        }
        var inner = Rewrite(node.Expression);
        if (inner == _row || inner.Type.IsValueType && !Lifted(node.Expression, inner)) return node.Update(inner);
        return Guard(inner, value => Expression.MakeMemberAccess(value, node.Member));
    }

    protected override Expression VisitUnary(UnaryExpression node) {
        if (node.Operand == null || node.NodeType == ExpressionType.Quote) return base.VisitUnary(node);
        if (node.Method != null && !node.Operand.Type.IsValueType) return Combine(new[] { new Operand(node.Operand, Accepts(node.Method)) }, read => node.Update(read[0]));
        var operand = Rewrite(node.Operand);
        // The length of a missing array and the value in a missing box are missing.
        var opened = !operand.Type.IsValueType && operand != _row && Navigates(node.Operand) &&
            (node.NodeType == ExpressionType.ArrayLength || node.NodeType == ExpressionType.Convert && node.Type.IsValueType && !ExpressionTools.IsNullable(node.Type));
        return opened || Lifted(node.Operand, operand) ? Guard(operand, value => Expression.MakeUnary(node.NodeType, value, node.Type, node.Method)) : node.Update(operand);
    }

    protected override Expression VisitBinary(BinaryExpression node) {
        switch (node.NodeType) {
            case ExpressionType.Coalesce:
                var fallback = Rewrite(node.Right);
                return Lifted(node.Right, fallback) && node.Conversion == null ? Expression.Coalesce(Visit(node.Left)!, fallback) : base.VisitBinary(node);
            case ExpressionType.AndAlso:
            case ExpressionType.OrElse:
                return base.VisitBinary(node);
            case ExpressionType.ArrayIndex:
                return Combine(new[] { new Operand(node.Left, Null.Missing), new Operand(node.Right) }, read => Expression.ArrayIndex(read[0], read[1]));
            default:
                // An operator of the framework on references, such as a comparison of versions, may refuse null as a method does.
                // Equality and the joining of texts are known to accept it.
                if (node.Method != null && node.Method.DeclaringType != typeof(string) && node.NodeType is not (ExpressionType.Equal or ExpressionType.NotEqual) &&
                    (!node.Left.Type.IsValueType || !node.Right.Type.IsValueType))
                    return Combine(new[] { new Operand(node.Left, Accepts(node.Method)), new Operand(node.Right, Accepts(node.Method)) }, read => node.Update(read[0], node.Conversion, read[1]));
                var left = Rewrite(node.Left);
                var right = Rewrite(node.Right);
                if (!Lifted(node.Left, left) && !Lifted(node.Right, right)) return node.Update(left, node.Conversion, right);
                // The C# lifted operators: arithmetic with a missing operand is missing, comparisons answer true or false.
                return Expression.MakeBinary(node.NodeType, Lift(left), Lift(right), false, node.Method);
        }
    }

    protected override Expression VisitConditional(ConditionalExpression node) {
        var test = Visit(node.Test)!;
        var whenTrue = Rewrite(node.IfTrue);
        var whenFalse = Rewrite(node.IfFalse);
        return Lifted(node.IfTrue, whenTrue) || Lifted(node.IfFalse, whenFalse)
            ? Expression.Condition(test, Lift(whenTrue), Lift(whenFalse))
            : node.Update(test, whenTrue, whenFalse);
    }

    protected override Expression VisitMethodCall(MethodCallExpression node) {
        var operands = node.Arguments.Select(argument => new Operand(argument, Accepts(node.Method)));
        return node.Object == null
            ? Combine(operands, read => Expression.Call(node.Method, read))
            : Combine(operands.Prepend(new Operand(node.Object, Null.Missing)), read => Expression.Call(read[0], node.Method, read.Skip(1)));
    }

    protected override Expression VisitIndex(IndexExpression node) =>
        Combine(node.Arguments.Select(argument => new Operand(argument, Accepts(node.Indexer?.GetMethod))).Prepend(new Operand(node.Object!, Null.Missing)), read => node.Update(read[0], read.Skip(1)));

    protected override Expression VisitInvocation(InvocationExpression node) =>
        node.Expression is LambdaExpression ? base.VisitInvocation(node) :
            Combine(node.Arguments.Select(argument => new Operand(argument)).Prepend(new Operand(node.Expression, Null.Missing)), read => node.Update(read[0], read.Skip(1)));

    protected override Expression VisitNew(NewExpression node) =>
        node.Arguments.Count == 0 ? node : Combine(node.Arguments.Select(argument => new Operand(argument, Accepts(node.Constructor))), read => node.Update(read));

    protected override Expression VisitNewArray(NewArrayExpression node) =>
        Combine(node.Expressions.Select(item => new Operand(item)), read => node.Update(read));

    protected override Expression VisitMemberInit(MemberInitExpression node) =>
        Construct(operand => node.Update(Make(node.NewExpression, operand), Bind(node.Bindings, operand)));

    protected override Expression VisitListInit(ListInitExpression node) =>
        Construct(operand => node.Update(Make(node.NewExpression, operand), Fill(node.Initializers, operand)));

    /// <summary>An object or list with its initializer is one operation over every value it is given: its parts cannot be
    /// rewritten on their own. <paramref name="build"/> passes each value, with the method that receives it, through its argument.</summary>
    private Expression Construct(Func<Func<Expression, MethodBase?, Expression>, Expression> build) {
        var operands = new List<Operand>();
        build((value, method) => { operands.Add(new Operand(value, method == null ? Null.Value : Accepts(method))); return value; });
        return Combine(operands, read => { var next = 0; return build((_, _) => read[next++]); });
    }

    private static NewExpression Make(NewExpression node, Func<Expression, MethodBase?, Expression> operand) =>
        node.Update(node.Arguments.Select(value => operand(value, node.Constructor)).ToArray());

    private static ElementInit[] Fill(IEnumerable<ElementInit> items, Func<Expression, MethodBase?, Expression> operand) =>
        items.Select(item => item.Update(item.Arguments.Select(value => operand(value, item.AddMethod)).ToArray())).ToArray();

    private static MemberBinding[] Bind(IEnumerable<MemberBinding> bindings, Func<Expression, MethodBase?, Expression> operand) => bindings.Select(binding => binding switch {
        MemberAssignment assigned => assigned.Update(operand(assigned.Expression, null)),
        MemberMemberBinding members => members.Update(Bind(members.Bindings, operand)),
        _ => (MemberBinding)((MemberListBinding)binding).Update(Fill(((MemberListBinding)binding).Initializers, operand))
    }).ToArray();

    /// <summary>What a null reference means to the operation that receives it.</summary>
    private enum Null {
        /// <summary>A value like any other.</summary>
        Value,
        /// <summary>A missing operand.</summary>
        Missing,
        /// <summary>A missing operand if the framework method throws for it, a value if the method answers.</summary>
        Asked
    }

    private readonly struct Operand {
        internal Operand(Expression node, Null none = Null.Value) { Node = node; None = none; }
        internal Expression Node { get; }
        internal Null None { get; }
    }

    internal static bool IsSpan(Type type) =>
        type.IsGenericType && type.GetGenericTypeDefinition().FullName is ("System.Span`1" or "System.ReadOnlySpan`1");

    /// <summary>The array or text an implicit conversion reads as a span, or null for another expression.</summary>
    private static Expression? SpanSource(Expression node) {
        if (!IsSpan(node.Type)) return null;
        var source = node switch {
            UnaryExpression { NodeType: ExpressionType.Convert } converted => converted.Operand,
            MethodCallExpression { Object: null, Method.Name: "op_Implicit" } call => call.Arguments[0],
            _ => null
        };
        return source?.Type.IsValueType == false ? source : null;
    }

    private static Null Accepts(MethodBase? method) => NullAnswer.OfFramework(method?.DeclaringType?.Assembly.GetName().Name) ? Null.Asked : Null.Value;

    /// <summary>An operation over operands that can be missing: it is missing when one of them is, as in a database.</summary>
    private Expression Combine(IEnumerable<Operand> operands, Func<Expression[], Expression> build) {
        var read = operands.ToArray();
        var variables = new List<ParameterExpression>();
        var steps = new List<Expression>();
        Expression? missing = null, asked = null;
        var bit = 0;
        var values = read.Select(operand => {
            if (operand.Node.NodeType == ExpressionType.Quote) return operand.Node;
            // The compiler reads an array through a span where it can; the array is what can be missing.
            if (operand.None != Null.Value && SpanSource(operand.Node) is Expression array && Navigates(array)) {
                var source = Expression.Variable(array.Type);
                variables.Add(source);
                steps.Add(Expression.Assign(source, Rewrite(array)));
                missing = ExpressionTools.Or(missing, ExpressionTools.IsNull(source));
                return operand.Node is UnaryExpression converted ? converted.Update(source) : ((MethodCallExpression)operand.Node).Update(null, new[] { source });
            }
            var value = Rewrite(operand.Node);
            var lifted = Lifted(operand.Node, value);
            if (!lifted && (operand.None == Null.Value || value.Type.IsValueType || value is LambdaExpression || value == _row || !Navigates(operand.Node))) return value;
            // Read once: guarding every operation of a chain by repeating it would double the work with each one.
            var held = Expression.Variable(value.Type);
            variables.Add(held);
            steps.Add(Expression.Assign(held, value));
            if (lifted || operand.None == Null.Missing) missing = ExpressionTools.Or(missing, ExpressionTools.IsNull(held));
            else {
                var refused = Expression.Condition(ExpressionTools.IsNull(held), Expression.Constant(NullAnswer.Bit(bit++)), Expression.Constant(0));
                asked = asked == null ? refused : Expression.Or(asked, refused);
            }
            return lifted ? Expression.Property(held, "Value") : (Expression)held;
        }).ToArray();
        var result = build(values);
        if (missing == null && asked == null) return result;
        // A span has no missing state: what reads it decides.
        if (IsSpan(result.Type)) return build(read.Select(operand => Visit(operand.Node)!).ToArray());
        if (result.Type == typeof(void)) steps.Add(result);
        else {
            result = Lift(result);
            if (asked != null) {
                var nulls = Expression.Variable(typeof(int));
                variables.Add(nulls);
                steps.Add(Expression.Assign(nulls, asked));
                result = Expression.Condition(Expression.Equal(nulls, Expression.Constant(0)), result, NullAnswer.Ask(values, build, nulls));
            }
            steps.Add(missing == null ? result : Expression.Condition(missing, Expression.Constant(null, result.Type), result));
        }
        return Expression.Block(variables, steps);
    }

    /// <summary>Whether an expression starts at a record (or an element of its collections) rather than at a captured or static value.</summary>
    private static bool Navigates(Expression node) {
        while (true) {
            if (node is MemberExpression member) {
                if (member.Expression == null) return false;
                node = member.Expression;
            } else if (node is UnaryExpression unary && unary.Operand != null) node = unary.Operand;
            else return !(node is ConstantExpression);
        }
    }

    private static bool Lifted(Expression original, Expression rewritten) => rewritten.Type != original.Type;

    internal static Expression Lift(Expression value) =>
        ExpressionTools.IsNullable(value.Type) ? value : Expression.Convert(value, typeof(Nullable<>).MakeGenericType(value.Type));

    private static Expression Guard(Expression inner, Func<Expression, Expression> access) {
        var read = Expression.Variable(inner.Type);
        var value = Lift(access(read.Type.IsValueType ? Expression.Property(read, "Value") : read));
        return Expression.Block(new[] { read }, Expression.Assign(read, inner),
            Expression.Condition(ExpressionTools.IsNull(read), Expression.Constant(null, value.Type), value));
    }
}

/// <summary>What one framework call answers to a null reference: its result, or a missing value when it refuses the null. Asking
/// the call itself needs no list of methods. A refusal is remembered with the operands that were null, so it costs one exception
/// for a query, not one for a row.</summary>
internal sealed class NullAnswer {
    private readonly ConcurrentDictionary<int, bool> _refused = new();

    /// <summary>The bit of an operand. Those from the 32nd on share the sign, which says that one of them was null but not which:
    /// such a refusal is not remembered.</summary>
    internal static int Bit(int operand) => operand < 31 ? 1 << operand : int.MinValue;

    /// <summary>The call over operands of which some are null (a bit for each). Its type accepts null.</summary>
    internal static Expression Ask(Expression[] values, Func<Expression[], Expression> build, Expression nulls) {
        var answer = Expression.Constant(new NullAnswer());
        // The delegate gets copies of its own: what a delegate captures is allocated for every row, asked or not.
        var copies = values.Select(value => value is LambdaExpression or ConstantExpression || value.NodeType == ExpressionType.Quote || NullSafeRewriter.IsSpan(value.Type) ? value : Expression.Variable(value.Type)).ToArray();
        var call = NullSafeRewriter.Lift(build(copies));
        var steps = values.Zip(copies, (value, copy) => value == copy ? null : Expression.Assign(copy, value)).OfType<Expression>()
            .Append(Expression.Call(answer, nameof(Read), new[] { call.Type }, Expression.Lambda(typeof(Func<>).MakeGenericType(call.Type), call), nulls));
        return Expression.Condition(Expression.Call(answer, nameof(Refused), null, nulls), Expression.Default(call.Type),
            Expression.Block(copies.Where((copy, index) => copy != values[index]).Cast<ParameterExpression>(), steps));
    }

    private bool Refused(int nulls) => _refused.ContainsKey(nulls);

    private TValue Read<TValue>(Func<TValue> call, int nulls) {
        try {
            return call();
        } catch (Exception error) when (error is ArgumentNullException or NullReferenceException && OfFramework(error.Source)) {
            // The host's own code, for example in a lambda the call runs, reports its errors as always.
            if (nulls > 0) _refused[nulls] = true;
            return default!;
        }
    }

    internal static bool OfFramework(string? assembly) =>
        assembly != null && (assembly is "mscorlib" or "netstandard" or "System" || assembly.StartsWith("System.", StringComparison.Ordinal));
}
