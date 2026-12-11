using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using VoiceKassa.Api;
using VoiceKassa.Api.Controllers;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class OrderControllerTests
{
    [Theory]
    [InlineData("restaurant-admin")]
    [InlineData("manager")]
    [InlineData("cashier")]
    [InlineData("waiter")]
    [InlineData("super-admin")]
    public async Task Start_RejectsUsersWhoAreNotCooks(string role)
    {
        var (controller, repository) = CreateController(role);

        var result = await controller.Start(44, CancellationToken.None);

        var error = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, error.StatusCode);
        Assert.Equal("Buyurtmani faqat oshpaz qabul qilishi mumkin.",
            error.Value!.GetType().GetProperty("error")!.GetValue(error.Value));
        repository.Verify(repo => repo.UpdateOrderStatusAsync(
            44, OrderStatus.InProgress, null, null, It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Start_AllowsCookToAcceptOrder()
    {
        var (controller, repository) = CreateController("cook", configureCookAccess: true);

        var result = await controller.Start(44, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        repository.Verify(repo => repo.UpdateOrderStatusAsync(
            44, OrderStatus.InProgress, null, null, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData("restaurant-admin")]
    [InlineData("manager")]
    [InlineData("cashier")]
    [InlineData("waiter")]
    [InlineData("super-admin")]
    public async Task Ready_RejectsUsersWhoAreNotCooks(string role)
    {
        var (controller, repository) = CreateController(role, orderStatus: OrderStatus.InProgress);

        var result = await controller.Ready(44, CancellationToken.None);

        var error = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, error.StatusCode);
        Assert.Equal("Buyurtmani faqat oshpaz tayyor deb belgilashi mumkin.",
            error.Value!.GetType().GetProperty("error")!.GetValue(error.Value));
        repository.Verify(repo => repo.UpdateOrderStatusAsync(
            44, OrderStatus.Ready, null, null, It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Ready_AllowsCookToMarkOrderReady()
    {
        var (controller, repository) = CreateController(
            "cook", configureCookAccess: true, orderStatus: OrderStatus.InProgress);

        var result = await controller.Ready(44, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        repository.Verify(repo => repo.UpdateOrderStatusAsync(
            44, OrderStatus.Ready, null, null, It.IsAny<CancellationToken>()), Times.Once);
    }

    private static (OrderController Controller, Mock<IOrderRepository> Repository) CreateController(
        string role,
        bool configureCookAccess = false,
        OrderStatus orderStatus = OrderStatus.Open)
    {
        const long businessId = 7;
        const string staffToken = "cook-session";
        var orderRepository = new Mock<IOrderRepository>();
        orderRepository.Setup(repo => repo.GetByIdAsync(44, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Order
            {
                Id = 44,
                BusinessId = businessId,
                TableId = 91,
                Status = orderStatus,
            });
        orderRepository.Setup(repo => repo.UpdateOrderStatusAsync(
                44, OrderStatus.InProgress, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        orderRepository.Setup(repo => repo.UpdateOrderStatusAsync(
                44, OrderStatus.Ready, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var businessRepository = new Mock<IBusinessRepository>();
        if (configureCookAccess)
        {
            businessRepository.Setup(repo => repo.GetOwnerByTokenAsync(staffToken, It.IsAny<CancellationToken>()))
                .ReturnsAsync((RestaurantOwner?)null);
            businessRepository.Setup(repo => repo.GetStaffByTokenAsync(staffToken, It.IsAny<CancellationToken>()))
                .ReturnsAsync(new Staff
                {
                    Id = 13,
                    BusinessId = businessId,
                    Role = StaffRole.Cook,
                    IsActive = true,
                });
            businessRepository.Setup(repo => repo.GetBusinessByIdAsync(businessId, It.IsAny<CancellationToken>()))
                .ReturnsAsync(new Business { Id = businessId, IsActive = true });
            businessRepository.Setup(repo => repo.GetOwnerByBusinessIdAsync(businessId, It.IsAny<CancellationToken>()))
                .ReturnsAsync(new RestaurantOwner
                {
                    BusinessId = businessId,
                    SubscriptionEndsAt = DateTime.UtcNow.AddDays(10),
                });
        }

        var reservationRepository = new Mock<IReservationRepository>();
        var logger = NullLogger<OrderService>.Instance;
        var reservationService = new ReservationService(
            reservationRepository.Object,
            businessRepository.Object,
            NullLogger<ReservationService>.Instance);
        var businessService = new BusinessService(
            businessRepository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());
        var controller = new OrderController(
            new OrderService(
                orderRepository.Object,
                businessRepository.Object,
                reservationRepository.Object,
                Mock.Of<IAiExtractionService>(),
                logger),
            reservationService,
            businessService)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        new[]
                        {
                            new Claim(JwtTokenService.RoleClaim, role),
                            new Claim(JwtTokenService.RestaurantIdClaim, businessId.ToString()),
                        },
                        authenticationType: "test",
                        nameType: ClaimTypes.Name,
                        roleType: JwtTokenService.RoleClaim)),
                },
            },
        };
        controller.Request.Headers["X-Owner-Token"] = staffToken;

        return (controller, orderRepository);
    }
}
