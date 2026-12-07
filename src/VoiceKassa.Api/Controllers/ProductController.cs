using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using VoiceKassa.Application.DTOs;
using VoiceKassa.Application.Services;

namespace VoiceKassa.Api.Controllers;

[Route("[controller]/[action]")]
[ApiController]
[Authorize]
public class ProductController : ApiControllerBase
{
    private readonly BusinessService _businessService;

    public ProductController(BusinessService businessService) => _businessService = businessService;

    /// <summary>Yangi mahsulot/taom qo'shish.</summary>
    [HttpPost]
    [SuperAdminReadOnly]
    public async Task<IActionResult> Create([FromBody] CreateProductRequest request, CancellationToken ct)
    {
        var access = await _businessService.AuthorizeOwnerAsync(request.BusinessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
        if (!access.Success) return Unauthorized(new { error = access.Error });
        var (success, error, product) = await _businessService.CreateProductAsync(request, ct);
        return success ? Ok(product) : BadRequest(new { error });
    }

    [HttpPut("{productId:long}")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> Update(long productId, [FromBody] UpdateProductRequest request, CancellationToken ct)
    {
        var existing = await _businessService.GetProductByIdAsync(productId, ct);
        if (existing is null) return NotFound(new { error = "Bunday mahsulot topilmadi." });

        var access = await _businessService.AuthorizeOwnerAsync(
            existing.BusinessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
        if (!access.Success) return Unauthorized(new { error = access.Error });

        var (success, error, product) = await _businessService.UpdateProductAsync(productId, request, ct);
        return success ? Ok(product) : BadRequest(new { error });
    }

    [HttpGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetByBusiness([FromQuery] long businessId, CancellationToken ct)
    {
        var accessError = EnsureBusinessReadAccess(businessId);
        if (accessError is not null) return accessError;
        var products = await _businessService.GetProductsAsync(businessId, ct);
        return Ok(products);
    }

    /// <summary>"Qaysi mahsulot tugayapti?" - qoldig'i chegaradan past mahsulotlar.</summary>
    [HttpGet("low-stock")]
    public async Task<IActionResult> GetLowStock([FromQuery] long businessId, CancellationToken ct)
    {
        var accessError = EnsureBusinessReadAccess(businessId);
        if (accessError is not null) return accessError;
        if (IsSuperAdminRole)
            return Ok(await _businessService.GetLowStockProductsAsync(businessId, ct));
        var token = Request.Headers["X-Owner-Token"].FirstOrDefault();
        var access = await _businessService.AuthorizeOwnerAsync(businessId, token, ct);
        if (!access.Success) return Unauthorized(new { error = access.Error });
        var products = await _businessService.GetLowStockProductsAsync(businessId, ct);
        return Ok(products);
    }

    [HttpPut("{productId:long}/stock")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> UpdateStock(long productId, [FromBody] UpdateStockRequest request, CancellationToken ct)
    {
        var product = await _businessService.GetProductByIdAsync(productId, ct);
        if (product is null) return NotFound(new { error = "Bunday mahsulot topilmadi." });
        var access = await _businessService.AuthorizeOwnerAsync(product.BusinessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
        if (!access.Success) return Unauthorized(new { error = access.Error });
        var (success, error) = await _businessService.UpdateStockAsync(productId, request, ct);
        return success ? NoContent() : NotFound(new { error });
    }
}
