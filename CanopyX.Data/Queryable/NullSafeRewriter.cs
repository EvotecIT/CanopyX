using System;
using System.Collections.Generic;
using System.Linq;
using System.Linq.Expressions;
using System.Reflection;
using System.Text.RegularExpressions;

namespace CanopyX.Data;

/// <summary>Guards member chains through optional references, as a database does, so in-memory queries see missing values
/// instead of failing.</summary>
/// <remarks>
/// Only navigation is guarded: members reached from a record. Captured values, static members and the members of
/// <see cref="Nullable{T}"/> keep their C# meaning. A guarded chain ending in a value type becomes nullable ("lifted"). The
/// operations a missing value passes through (conversions, arithmetic, conditional branches, array elements, calls on it and
/// framework calls that refuse null) are lifted with it; anywhere else the expression gets the type it was written for back.
/// </remarks>
internal sealed class NullSafeRewriter : ExpressionVisitor {
    private readonly ParameterExpression _row;
    internal NullSafeRewriter(ParameterExpression row) { _row = row; }

    /// <summary>Rewrites a mapped body; the result is nullable where a missing reference can make it missing.</summary>
    internal Expression Rewrite(Expression node) => base.Visit(node)!;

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
        var operand = Rewrite(node.Operand);
        // The length of a missing array and the value in a missing box are missing.
        var opened = !operand.Type.IsValueType && operand != _row && Navigates(node.Operand) &&
            (node.NodeType == ExpressionType.ArrayLength || node.NodeType == ExpressionType.Convert && node.Method == null && node.Type.IsValueType && !ExpressionTools.IsNullable(node.Type));
        if (opened) return Guard(operand, value => Expression.MakeUnary(node.NodeType, value, node.Type));
        if (!Lifted(node.Operand, operand)) return node.Update(operand);
        switch (node.NodeType) {
            case ExpressionType.Convert:
            case ExpressionType.ConvertChecked:
            case ExpressionType.Negate:
            case ExpressionType.NegateChecked:
            case ExpressionType.UnaryPlus:
            case ExpressionType.Not:
                return Guard(operand, value => Expression.MakeUnary(node.NodeType, value, node.Type, node.Method));
            default:
                return base.VisitUnary(node);
        }
    }

    protected override Expression VisitBinary(BinaryExpression node) {
        switch (node.NodeType) {
            case ExpressionType.Coalesce:
                var fallback = Rewrite(node.Right);
                return Lifted(node.Right, fallback) && node.Conversion == null ? Expression.Coalesce(Visit(node.Left)!, fallback) : base.VisitBinary(node);
            case ExpressionType.ArrayIndex when Navigates(node.Left):
                var index = Visit(node.Right)!;
                return Guard(Rewrite(node.Left), items => Expression.ArrayIndex(items, index));
            case ExpressionType.Equal:
            case ExpressionType.NotEqual:
            case ExpressionType.LessThan:
            case ExpressionType.LessThanOrEqual:
            case ExpressionType.GreaterThan:
            case ExpressionType.GreaterThanOrEqual:
            case ExpressionType.Add:
            case ExpressionType.AddChecked:
            case ExpressionType.Subtract:
            case ExpressionType.SubtractChecked:
            case ExpressionType.Multiply:
            case ExpressionType.MultiplyChecked:
            case ExpressionType.Divide:
            case ExpressionType.Modulo:
            case ExpressionType.And:
            case ExpressionType.Or:
            case ExpressionType.ExclusiveOr:
                var left = Rewrite(node.Left);
                var right = Rewrite(node.Right);
                if (!Lifted(node.Left, left) && !Lifted(node.Right, right)) return node.Update(left, node.Conversion, right);
                // The C# lifted operators: arithmetic with a missing operand is missing, comparisons answer true or false.
                return Expression.MakeBinary(node.NodeType, Lift(left), Lift(right), false, node.Method);
            default:
                return base.VisitBinary(node);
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
        var variables = new List<ParameterExpression>();
        var steps = new List<Expression>();
        Expression? missing = null;
        // A call with a missing operand is missing, as in a database: one that lost its value on the way, the reference the
        // method is called on, or an argument a framework method refuses when it is null. Any other method gets the null.
        Expression Operand(Expression original, bool refused) {
            if (original.NodeType == ExpressionType.Quote) return original;
            var value = Rewrite(original);
            var lifted = Lifted(original, value);
            if (!lifted && (!refused || value.Type.IsValueType || value == _row || !Navigates(original))) return value;
            // Read once: guarding every call of a chain by repeating it would double the work with each call.
            var read = Expression.Variable(value.Type);
            variables.Add(read);
            steps.Add(Expression.Assign(read, value));
            missing = ExpressionTools.Or(missing, ExpressionTools.IsNull(read));
            return lifted ? Expression.Property(read, "Value") : read;
        }
        var target = node.Object == null ? null : Operand(node.Object, true);
        var parameters = node.Method.GetParameters();
        var arguments = node.Arguments.Select((argument, index) => Operand(argument, RefusesNull(node.Method, parameters[index]))).ToArray();
        var call = Expression.Call(target, node.Method, arguments);
        if (missing == null) return call;
        if (node.Type == typeof(void)) steps.Add(call);
        else {
            var lifted = Lift(call);
            steps.Add(Expression.Condition(missing, Expression.Constant(null, lifted.Type), lifted));
        }
        return Expression.Block(variables, steps);
    }

    /// <summary>Whether a framework method throws for null in this parameter. A method that is not listed answers for itself, as
    /// <see cref="string.IsNullOrEmpty"/> or a method of the host does.</summary>
    private static bool RefusesNull(MethodInfo method, ParameterInfo parameter) {
        var type = method.DeclaringType;
        if (type == typeof(Enumerable)) return parameter.Name is "source" or "first" or "second" or "outer" or "inner";
        if (type == typeof(Regex)) return parameter.Name == "input";
        if (method.Name is "get_Item" or "ContainsKey") return parameter.Name == "key";
        if (parameter.ParameterType != typeof(string)) return false;
        if (type == typeof(string)) return !method.IsStatic && method.Name is ("Contains" or "StartsWith" or "EndsWith" or "IndexOf" or "LastIndexOf" or "Insert");
        return method.IsStatic && method.Name is ("Parse" or "ParseExact") && type?.Assembly == typeof(object).Assembly && parameter.Name is ("s" or "input" or "value");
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

    private static Expression Lift(Expression value) =>
        ExpressionTools.IsNullable(value.Type) ? value : Expression.Convert(value, typeof(Nullable<>).MakeGenericType(value.Type));

    private static Expression Guard(Expression inner, Func<Expression, Expression> access) {
        var read = Expression.Variable(inner.Type);
        var value = Lift(access(read.Type.IsValueType ? Expression.Property(read, "Value") : read));
        return Expression.Block(new[] { read }, Expression.Assign(read, inner),
            Expression.Condition(ExpressionTools.IsNull(read), Expression.Constant(null, value.Type), value));
    }
}
