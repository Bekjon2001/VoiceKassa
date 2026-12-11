using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using VoiceKassa.Api.Controllers;
using VoiceKassa.Application.DTOs;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.Domain.Entities;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class ProductControllerTests
{
    [Fact]
    public async Task GetByBusiness_AllowsAnonymousCustomersToReadMenu()
    {
        var businessRepository = new Mock<IBusinessRepository>();
        businessRepository.Setup(repo => repo.GetProductsByBusinessAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Product>
            {
                new() { Id = 12, BusinessId = 7, Name = "Osh", Price = 25000, IsAvailable = true },
            });
        var controller = new ProductController(new BusinessService(
            businessRepository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>()))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext(),
            },
        };

        var result = await controller.GetByBusiness(7, CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(result);
        var products = Assert.IsType<List<ProductResponse>>(ok.Value);
        Assert.Single(products);
        Assert.Equal("Osh", products[0].Name);
    }
}
