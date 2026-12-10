using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using VoiceKassa.Application.DTOs;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class StaffRoleTests
{
    [Fact]
    public async Task LoginStaffAsync_ValidAccountIssuesRestaurantScopedToken()
    {
        var staff = new Staff
        {
            Id = 12,
            BusinessId = 7,
            FullName = "Ali Valiyev",
            Login = "ali",
            PasswordHash = PasswordHasher.Hash("secure-pass-1"),
            Role = StaffRole.Cashier,
            IsActive = true,
        };
        var business = new Business { Id = 7, Name = "Burger Zone", IsActive = true };
        var repository = new Mock<IBusinessRepository>();
        repository.Setup(repo => repo.GetStaffByLoginAsync("ali", It.IsAny<CancellationToken>()))
            .ReturnsAsync(staff);
        repository.Setup(repo => repo.GetBusinessByIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(business);
        repository.Setup(repo => repo.GetOwnerByBusinessIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RestaurantOwner { BusinessId = 7, SubscriptionEndsAt = DateTime.UtcNow.AddDays(10) });
        repository.Setup(repo => repo.UpdateStaffAccessTokenAsync(12, It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var issuer = new Mock<IAccessTokenIssuer>();
        issuer.Setup(tokenIssuer => tokenIssuer.CreateStaffToken(
                12, "cashier", 7, It.IsAny<string>()))
            .Returns("staff-jwt");
        var service = new BusinessService(
            repository.Object,
            NullLogger<BusinessService>.Instance,
            issuer.Object);

        var (success, error, result) = await service.LoginStaffAsync(
            new LoginRequest { Login = "ALI", Password = "secure-pass-1" });

        Assert.True(success);
        Assert.Null(error);
        Assert.NotNull(result);
        Assert.Equal("staff-jwt", result.AccessToken);
        Assert.Equal(7, result.BusinessId);
        Assert.Equal("cashier", result.Role);
        issuer.Verify(tokenIssuer => tokenIssuer.CreateStaffToken(12, "cashier", 7, It.IsAny<string>()), Times.Once);
    }

    [Fact]
    public async Task CashierTokenCannotUseManagerAccess_AndIsBoundToItsBusiness()
    {
        const string token = "cashier-session";
        var repository = new Mock<IBusinessRepository>();
        repository.Setup(repo => repo.GetStaffByTokenAsync(token, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Staff
            {
                Id = 12,
                BusinessId = 7,
                Role = StaffRole.Cashier,
                IsActive = true,
                AccessToken = token,
            });
        repository.Setup(repo => repo.GetBusinessByIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Business { Id = 7, IsActive = true });
        repository.Setup(repo => repo.GetOwnerByBusinessIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RestaurantOwner { BusinessId = 7, SubscriptionEndsAt = DateTime.UtcNow.AddDays(10) });
        var service = new BusinessService(
            repository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());

        var ownerAccess = await service.AuthorizeOwnerAsync(7, token);
        var cashierAccess = await service.AuthorizeBusinessStaffAsync(7, token, default, StaffRole.Cashier);
        var waiterAccess = await service.AuthorizeBusinessStaffAsync(7, token, default, StaffRole.Waiter);
        var otherBusinessAccess = await service.AuthorizeBusinessStaffAsync(8, token, default, StaffRole.Cashier);

        Assert.False(ownerAccess.Success);
        Assert.True(cashierAccess.Success);
        Assert.False(waiterAccess.Success);
        Assert.False(otherBusinessAccess.Success);
    }

    [Fact]
    public async Task ManagerTokenCanUseFullBusinessAccess()
    {
        const string token = "manager-session";
        var repository = new Mock<IBusinessRepository>();
        repository.Setup(repo => repo.GetStaffByTokenAsync(token, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Staff
            {
                Id = 13,
                BusinessId = 7,
                Role = StaffRole.Manager,
                IsActive = true,
                AccessToken = token,
            });
        repository.Setup(repo => repo.GetBusinessByIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Business { Id = 7, IsActive = true });
        repository.Setup(repo => repo.GetOwnerByBusinessIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RestaurantOwner { BusinessId = 7, SubscriptionEndsAt = DateTime.UtcNow.AddDays(10) });
        var service = new BusinessService(
            repository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());

        var access = await service.AuthorizeOwnerAsync(7, token);

        Assert.True(access.Success);
    }

    [Fact]
    public async Task UpdateStaffCredentialsAsync_UpdatesLoginAndStoresOnlyPasswordHash()
    {
        var staff = new Staff
        {
            Id = 21,
            BusinessId = 7,
            FullName = "Ali Valiyev",
            Login = null,
            Role = StaffRole.Cashier,
            IsActive = true,
        };
        var repository = new Mock<IBusinessRepository>();
        repository.Setup(repo => repo.GetStaffByIdAsync(21, It.IsAny<CancellationToken>()))
            .ReturnsAsync(staff);
        repository.Setup(repo => repo.IsStaffLoginTakenAsync("ali.cashier", 21, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        repository.Setup(repo => repo.UpdateStaffCredentialsAsync(
                21, "ali.cashier", It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Callback<long, string, string, CancellationToken>((_, login, hash, _) =>
            {
                staff.Login = login;
                staff.PasswordHash = hash;
            })
            .ReturnsAsync(true);
        var service = new BusinessService(
            repository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());

        var (success, error, result) = await service.UpdateStaffCredentialsAsync(
            21,
            new UpdateStaffCredentialsRequest { Login = " Ali.Cashier ", Password = "pw1" });

        Assert.True(success);
        Assert.Null(error);
        Assert.NotNull(result);
        Assert.Equal("ali.cashier", result.Login);
        Assert.True(PasswordHasher.Verify("pw1", staff.PasswordHash!));
        Assert.NotEqual("pw1", staff.PasswordHash);
    }

    [Fact]
    public async Task CreateStaffAsync_AcceptsPasswordShorterThanEightCharacters()
    {
        var repository = new Mock<IBusinessRepository>();
        repository.Setup(repo => repo.GetBusinessByIdAsync(7, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Business { Id = 7, IsActive = true });
        repository.Setup(repo => repo.IsStaffLoginTakenAsync("ali", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        repository.Setup(repo => repo.CreateStaffAsync(It.IsAny<Staff>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Staff staff, CancellationToken _) => staff);
        var service = new BusinessService(
            repository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());

        var (success, error, result) = await service.CreateStaffAsync(new CreateStaffRequest
        {
            BusinessId = 7,
            FullName = "Ali Valiyev",
            Login = "ali",
            Password = "pw1",
            Role = StaffRole.Cashier,
        });

        Assert.True(success);
        Assert.Null(error);
        Assert.NotNull(result);
        repository.Verify(repo => repo.CreateStaffAsync(
            It.Is<Staff>(staff => PasswordHasher.Verify("pw1", staff.PasswordHash)),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task MarkOrderReadyAsync_OnlyTransitionsInProgressOrders()
    {
        var order = new Order
        {
            Id = 44,
            BusinessId = 7,
            Status = OrderStatus.InProgress,
            Items = new List<OrderItem>(),
        };
        var repository = new Mock<IOrderRepository>();
        repository.Setup(repo => repo.GetByIdAsync(44, It.IsAny<CancellationToken>()))
            .ReturnsAsync(order);
        repository.Setup(repo => repo.UpdateOrderStatusAsync(
                44, OrderStatus.Ready, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        var service = new OrderService(
            repository.Object,
            Mock.Of<IBusinessRepository>(),
            Mock.Of<IReservationRepository>(),
            Mock.Of<IAiExtractionService>(),
            NullLogger<OrderService>.Instance);

        var (success, error, result) = await service.MarkOrderReadyAsync(44);

        Assert.True(success);
        Assert.Null(error);
        Assert.NotNull(result);
        Assert.Equal(OrderStatus.Ready, result.Status);
    }

    [Fact]
    public async Task CloseOrderAsync_RequiresReadyStatusWhenRequestedByCashier()
    {
        var repository = new Mock<IOrderRepository>();
        repository.Setup(repo => repo.CloseAtomicallyAsync(
                44, PaymentType.Card, It.IsAny<CancellationToken>(), OrderStatus.Ready))
            .ReturnsAsync((false, "Buyurtma tayyor emas.", (Order?)null));
        var service = new OrderService(
            repository.Object,
            Mock.Of<IBusinessRepository>(),
            Mock.Of<IReservationRepository>(),
            Mock.Of<IAiExtractionService>(),
            NullLogger<OrderService>.Instance);

        var result = await service.CloseOrderAsync(
            44,
            new CloseOrderRequest { PaymentType = PaymentType.Card },
            requiredStatus: OrderStatus.Ready);

        Assert.False(result.Success);
        repository.Verify(repo => repo.CloseAtomicallyAsync(
            44, PaymentType.Card, It.IsAny<CancellationToken>(), OrderStatus.Ready), Times.Once);
    }

    [Fact]
    public async Task UpdateProductAsync_UpdatesEditableMenuFields()
    {
        var product = new Product
        {
            Id = 9,
            BusinessId = 7,
            Name = "Cola",
            Price = 15000,
            IsAvailable = true,
            Aliases = new List<string> { "drink", "cola zero" },
        };
        var repository = new Mock<IBusinessRepository>();
        repository.Setup(repo => repo.GetProductByIdAsync(9, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);
        repository.Setup(repo => repo.UpdateProductAsync(product, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);
        var service = new BusinessService(
            repository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());

        var (success, error, updated) = await service.UpdateProductAsync(9, new UpdateProductRequest
        {
            Name = "Cola 1L",
            Price = 18000,
            Aliases = new List<string> { " drink ", "cola zero", "COLA ZERO" },
            IsAvailable = false,
        });

        Assert.True(success);
        Assert.Null(error);
        Assert.NotNull(updated);
        Assert.Equal("Cola 1L", updated.Name);
        Assert.Equal(18000, updated.Price);
        Assert.False(updated.IsAvailable);
        Assert.Equal(new[] { "drink", "cola zero" }, updated.Aliases);
        repository.Verify(repo => repo.UpdateProductAsync(product, It.IsAny<CancellationToken>()), Times.Once);
    }
}
