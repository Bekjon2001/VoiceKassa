using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using VoiceKassa.Api;
using VoiceKassa.Api.Controllers;
using VoiceKassa.Application.DTOs;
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
        var (controller, repository) = CreateController("cook", configureStaffAccess: true);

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
            "cook", configureStaffAccess: true, orderStatus: OrderStatus.InProgress);

        var result = await controller.Ready(44, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        repository.Verify(repo => repo.UpdateOrderStatusAsync(
            44, OrderStatus.Ready, null, null, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData("restaurant-admin")]
    [InlineData("manager")]
    [InlineData("cashier")]
    [InlineData("waiter")]
    [InlineData("super-admin")]
    public async Task Cancel_RejectsStaffWhoAreNotCooks(string role)
    {
        var (controller, repository) = CreateController(role);

        var result = await controller.Cancel(44, null, CancellationToken.None);

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
        repository.Verify(repo => repo.CancelAtomicallyAsync(
            44, It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Theory]
    [InlineData(OrderStatus.InProgress)]
    [InlineData(OrderStatus.Ready)]
    public async Task Cancel_RejectsCustomerAfterCookAcceptedOrder(OrderStatus status)
    {
        var (controller, repository) = CreateController(
            "", orderStatus: status, authenticated: false, configureCustomerAccess: true);

        var result = await controller.Cancel(44, null, CancellationToken.None);

        var error = Assert.IsType<ObjectResult>(result);
        Assert.Equal(StatusCodes.Status403Forbidden, error.StatusCode);
        Assert.Equal(
            "Oshpaz buyurtmani qabul qildi, endi bekor qilib bo‘lmaydi. Ofitsiantga murojaat qiling.",
            error.Value!.GetType().GetProperty("error")!.GetValue(error.Value));
        repository.Verify(repo => repo.CancelAtomicallyAsync(
            44, It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Cancel_AllowsCustomerToCancelOwnOpenOrder()
    {
        var (controller, repository) = CreateController(
            "", authenticated: false, configureCustomerAccess: true);

        var result = await controller.Cancel(44, null, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        repository.Verify(repo => repo.CancelAtomicallyAsync(
            44, It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData(OrderStatus.Open)]
    [InlineData(OrderStatus.InProgress)]
    [InlineData(OrderStatus.Ready)]
    public async Task Cancel_AllowsCookToCancelAnyActiveOrder(OrderStatus status)
    {
        var (controller, repository) = CreateController(
            "cook", configureStaffAccess: true, orderStatus: status);

        var result = await controller.Cancel(44, null, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        repository.Verify(repo => repo.CancelAtomicallyAsync(
            44, It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData("restaurant-admin")]
    [InlineData("manager")]
    [InlineData("cashier")]
    [InlineData("waiter")]
    [InlineData("super-admin")]
    public async Task RemoveItem_RejectsStaffWhoAreNotCooks(string role)
    {
        var (controller, repository) = CreateController(role);

        var result = await controller.RemoveItem(44, 9, CancellationToken.None);

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
        repository.Verify(repo => repo.RemoveItemAtomicallyAsync(
            44, 9, It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task RemoveItem_AllowsCook()
    {
        var (controller, repository) = CreateController("cook", configureStaffAccess: true);

        var result = await controller.RemoveItem(44, 9, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        repository.Verify(repo => repo.RemoveItemAtomicallyAsync(
            44, 9, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData("cashier")]
    [InlineData("waiter")]
    public async Task GetOpen_ReturnsAllActiveStatusesForStaff(string role)
    {
        var orders = new[]
        {
            new Order { Id = 1, BusinessId = 7, Status = OrderStatus.Open },
            new Order { Id = 2, BusinessId = 7, Status = OrderStatus.InProgress },
            new Order { Id = 3, BusinessId = 7, Status = OrderStatus.Ready },
        };
        var (controller, _) = CreateController(
            role, configureStaffAccess: true, openOrders: orders);

        var result = await controller.GetOpen(7, CancellationToken.None);

        var response = Assert.IsType<OkObjectResult>(result);
        var returnedOrders = Assert.IsAssignableFrom<List<OrderResponse>>(response.Value);
        Assert.Equal(new[] { OrderStatus.Open, OrderStatus.InProgress, OrderStatus.Ready },
            returnedOrders.Select(order => order.Status));
    }

    private static (OrderController Controller, Mock<IOrderRepository> Repository) CreateController(
        string role,
        bool configureStaffAccess = false,
        OrderStatus orderStatus = OrderStatus.Open,
        bool authenticated = true,
        bool configureCustomerAccess = false,
        Order[]? openOrders = null)
    {
        const long businessId = 7;
        const string staffToken = "staff-session";
        var orderRepository = new Mock<IOrderRepository>();
        orderRepository.Setup(repo => repo.GetByIdAsync(44, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Order
            {
                Id = 44,
                BusinessId = businessId,
                TableId = 91,
                ReservationId = configureCustomerAccess ? 29 : null,
                Status = orderStatus,
            });
        orderRepository.Setup(repo => repo.GetOpenByBusinessAsync(businessId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(openOrders?.ToList() ?? new List<Order>());
        orderRepository.Setup(repo => repo.CancelAtomicallyAsync(
                44, It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((true, null, new Order
            {
                Id = 44,
                BusinessId = businessId,
                TableId = 91,
                Status = OrderStatus.Cancelled,
            }));
        orderRepository.Setup(repo => repo.RemoveItemAtomicallyAsync(
                44, 9, It.IsAny<CancellationToken>()))
            .ReturnsAsync((true, null, new Order
            {
                Id = 44,
                BusinessId = businessId,
                TableId = 91,
                Status = orderStatus,
            }));
        orderRepository.Setup(repo => repo.UpdateOrderStatusAsync(
                44, OrderStatus.InProgress, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        orderRepository.Setup(repo => repo.UpdateOrderStatusAsync(
                44, OrderStatus.Ready, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var businessRepository = new Mock<IBusinessRepository>();
        if (configureStaffAccess)
        {
            Assert.True(Enum.TryParse<StaffRole>(role, true, out var staffRole));
            businessRepository.Setup(repo => repo.GetOwnerByTokenAsync(staffToken, It.IsAny<CancellationToken>()))
                .ReturnsAsync((RestaurantOwner?)null);
            businessRepository.Setup(repo => repo.GetStaffByTokenAsync(staffToken, It.IsAny<CancellationToken>()))
                .ReturnsAsync(new Staff
                {
                    Id = 13,
                    BusinessId = businessId,
                    Role = staffRole,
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
        if (configureCustomerAccess)
        {
            reservationRepository.Setup(repo => repo.GetBySessionTokenAsync(
                    "table-session", It.IsAny<CancellationToken>()))
                .ReturnsAsync(new Reservation
                {
                    Id = 29,
                    BusinessId = businessId,
                    TableId = 91,
                    SessionToken = "table-session",
                });
        }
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
                    User = CreateUser(role, businessId, authenticated),
                },
            },
        };
        if (configureStaffAccess)
            controller.Request.Headers["X-Owner-Token"] = staffToken;
        if (configureCustomerAccess)
            controller.Request.Headers["X-Table-Token"] = "table-session";

        return (controller, orderRepository);
    }

    private static ClaimsPrincipal CreateUser(string role, long businessId, bool authenticated)
    {
        var claims = new List<Claim>();
        if (!string.IsNullOrWhiteSpace(role))
            claims.Add(new Claim(JwtTokenService.RoleClaim, role));
        if (authenticated)
            claims.Add(new Claim(JwtTokenService.RestaurantIdClaim, businessId.ToString()));

        return new ClaimsPrincipal(new ClaimsIdentity(
            claims,
            authenticationType: authenticated ? "test" : null,
            nameType: ClaimTypes.Name,
            roleType: JwtTokenService.RoleClaim));
    }
}
