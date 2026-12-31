using System;
using System.Linq;
using System.Linq.Expressions;

namespace CanopyX.Data;

/// <summary>Guards member chains through optional references, as a database does, so in-memory queries see missing values
/// instead of failing.</summary>
/// <remarks>
/// Only navigation is guarded: members reached from a record. Captured values, static members and the members of
/// <see cref="Nullable{T}"/> keep their C# meaning. A guarded chain ending in a value type becomes nullable ("lifted"). The
/// operations a missing value passes through (conversions, arithmetic, conditional branches, method calls) are lifted with it;
/// anywhere else the expression gets the type it was written for back.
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
        var target = node.Object == null ? null : Rewrite(node.Object);
        var arguments = node.Arguments.Select(argument => argument.NodeType == ExpressionType.Quote ? argument : Rewrite(argument)).ToArray();
        Expression? missing = null;
        // A call with a missing operand is missing, as in a database.
        Expression Operand(Expression original, Expression value) {
            if (!Lifted(original, value)) return value;
            missing = ExpressionTools.Or(missing, ExpressionTools.IsNull(value));
            return Expression.Property(value, "Value");
        }
        if (target != null) target = Operand(node.Object!, target);
        for (var i = 0; i < arguments.Length; i++) arguments[i] = Operand(node.Arguments[i], arguments[i]);
        var call = Expression.Call(target, node.Method, arguments);
        if (missing == null || node.Type == typeof(void)) return call;
        var lifted = Lift(call);
        return Expression.Condition(missing, Expression.Constant(null, lifted.Type), lifted);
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
        var value = Lift(access(inner.Type.IsValueType ? Expression.Property(inner, "Value") : inner));
        return Expression.Condition(ExpressionTools.IsNull(inner), Expression.Constant(null, value.Type), value);
    }
}
