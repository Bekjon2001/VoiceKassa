using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace VoiceKassa.Api;

public sealed class CashierAccessFilter : IAsyncActionFilter
{
    public Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (!context.HttpContext.User.IsInRole("cashier") || IsAllowed(context))
            return next();

        context.Result = new ObjectResult(new { error = "Kassirga bu amal uchun ruxsat yo'q." })
        {
            StatusCode = StatusCodes.Status403Forbidden,
        };
        return Task.CompletedTask;
    }

    private static bool IsAllowed(ActionExecutingContext context)
    {
        var routeValues = context.ActionDescriptor.RouteValues;
        if (!routeValues.TryGetValue("controller", out var controller) ||
            !routeValues.TryGetValue("action", out var action))
            return false;

        var method = context.HttpContext.Request.Method;
        return (string.Equals(controller, "Order", StringComparison.OrdinalIgnoreCase) &&
                ((string.Equals(action, "GetOpen", StringComparison.OrdinalIgnoreCase) &&
                  string.Equals(method, HttpMethods.Get, StringComparison.OrdinalIgnoreCase)) ||
                 (string.Equals(action, "GetById", StringComparison.OrdinalIgnoreCase) &&
                  string.Equals(method, HttpMethods.Get, StringComparison.OrdinalIgnoreCase)) ||
                 (string.Equals(action, "Close", StringComparison.OrdinalIgnoreCase) &&
                  string.Equals(method, HttpMethods.Post, StringComparison.OrdinalIgnoreCase)))) ||
               (string.Equals(controller, "Query", StringComparison.OrdinalIgnoreCase) &&
                string.Equals(action, "GetSummary", StringComparison.OrdinalIgnoreCase) &&
                string.Equals(method, HttpMethods.Get, StringComparison.OrdinalIgnoreCase));
    }
}
