using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using VoiceKassa.Api;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class CashierAccessFilterTests
{
    [Theory]
    [InlineData("Order", "GetOpen", "GET")]
    [InlineData("Order", "GetById", "GET")]
    [InlineData("Order", "Close", "POST")]
    [InlineData("Query", "GetSummary", "GET")]
    public async Task CashierAccessFilter_AllowsOnlyCashierOperations(
        string controller, string action, string method)
    {
        var context = CreateContext(controller, action, method, "cashier");
        var nextCalled = false;

        await new CashierAccessFilter().OnActionExecutionAsync(context, () =>
        {
            nextCalled = true;
            return Task.FromResult(new ActionExecutedContext(
                context, new List<IFilterMetadata>(), controller: null!));
        });

        Assert.True(nextCalled);
        Assert.Null(context.Result);
    }

    [Theory]
    [InlineData("Order", "Cancel", "POST")]
    [InlineData("Business", "GetTables", "GET")]
    [InlineData("Business", "GetStaff", "GET")]
    [InlineData("Business", "GetById", "GET")]
    [InlineData("Business", "UpdateStaffSalary", "PUT")]
    [InlineData("Product", "GetLowStock", "GET")]
    [InlineData("Product", "Create", "POST")]
    [InlineData("Reservation", "GetList", "GET")]
    [InlineData("Reservation", "Create", "POST")]
    [InlineData("Query", "GetSummary", "POST")]
    public async Task CashierAccessFilter_RejectsOtherOperations(
        string controller, string action, string method)
    {
        var context = CreateContext(controller, action, method, "cashier");
        var nextCalled = false;

        await new CashierAccessFilter().OnActionExecutionAsync(context, () =>
        {
            nextCalled = true;
            return Task.FromResult(new ActionExecutedContext(
                context, new List<IFilterMetadata>(), controller: null!));
        });

        Assert.False(nextCalled);
        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(context.Result).StatusCode);
    }

    [Fact]
    public async Task CashierAccessFilter_DoesNotChangeOtherRoles()
    {
        var context = CreateContext("Order", "Cancel", "POST", "cook");
        var nextCalled = false;

        await new CashierAccessFilter().OnActionExecutionAsync(context, () =>
        {
            nextCalled = true;
            return Task.FromResult(new ActionExecutedContext(
                context, new List<IFilterMetadata>(), controller: null!));
        });

        Assert.True(nextCalled);
        Assert.Null(context.Result);
    }

    private static ActionExecutingContext CreateContext(
        string controller, string action, string method, string role)
    {
        var identity = new ClaimsIdentity(
            new[] { new Claim("role", role) },
            authenticationType: "test",
            nameType: "name",
            roleType: "role");
        var httpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(identity),
        };
        httpContext.Request.Method = method;
        var actionContext = new ActionContext(
            httpContext,
            new RouteData(),
            new ActionDescriptor
            {
                RouteValues = new Dictionary<string, string?>
                {
                    ["controller"] = controller,
                    ["action"] = action,
                },
            },
            new ModelStateDictionary());

        return new ActionExecutingContext(
            actionContext,
            new List<IFilterMetadata>(),
            new Dictionary<string, object?>(),
            controller: null!);
    }
}
