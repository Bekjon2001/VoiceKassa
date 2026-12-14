using System.Security.Claims;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using VoiceKassa.Api;
using VoiceKassa.Api.Configuration;
using VoiceKassa.Api.Controllers;
using VoiceKassa.Application.DTOs;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class TableReservationWorkflowTests
{
    private const long BusinessId = 7;
    private const long TableId = 91;
    private const string AccessToken = "staff-token";

    [Fact]
    public async Task ReservationCreate_RejectsWaiterWithForbidden()
    {
        var fixture = CreateFixture("waiter");
        var reservationController = CreateReservationController("waiter", fixture);

        var result = await reservationController.Create(CreateReservationRequest(), CancellationToken.None);

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
        fixture.ReservationRepository.Verify(
            repo => repo.AddAsync(It.IsAny<Reservation>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Theory]
    [InlineData("manager")]
    [InlineData("restaurant-admin")]
    public async Task ReservationCreate_AllowsManagerAndOwner(string role)
    {
        var fixture = CreateFixture(role);
        var reservationController = CreateReservationController(role, fixture);

        var result = await reservationController.Create(CreateReservationRequest(), CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        fixture.ReservationRepository.Verify(
            repo => repo.AddAsync(It.IsAny<Reservation>(), It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Theory]
    [InlineData(TableStatus.Free)]
    [InlineData(TableStatus.Occupied)]
    [InlineData(TableStatus.Reserved)]
    [InlineData(TableStatus.NeedsCleaning)]
    public async Task UpdateTableStatus_AllowsWaiterToSetAnyStatus(TableStatus targetStatus)
    {
        var initialStatus = targetStatus == TableStatus.Free
            ? TableStatus.Occupied
            : TableStatus.Free;
        var fixture = CreateFixture("waiter", initialStatus);

        var result = await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = targetStatus }, CancellationToken.None);

        Assert.IsType<NoContentResult>(result);
        fixture.BusinessRepository.Verify(
            repo => repo.UpdateTableStatusAsync(TableId, targetStatus, It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Theory]
    [InlineData("cashier")]
    [InlineData("cook")]
    [InlineData("super-admin")]
    public async Task UpdateTableStatus_RejectsRolesWithoutPermission(string role)
    {
        var fixture = CreateFixture(role);

        var result = await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = TableStatus.Reserved }, CancellationToken.None);

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<ObjectResult>(result).StatusCode);
        fixture.BusinessRepository.Verify(
            repo => repo.UpdateTableStatusAsync(
                TableId, It.IsAny<TableStatus>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Theory]
    [InlineData("restaurant-admin")]
    [InlineData("manager")]
    [InlineData("waiter")]
    [InlineData("cashier")]
    [InlineData("cook")]
    public async Task UpdateTableStatus_RejectsTableWithOpenOrder(string role)
    {
        var fixture = CreateFixture(role, hasOpenOrder: true);

        var result = await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = TableStatus.Free }, CancellationToken.None);

        var expectedStatus = role is "cashier" or "cook"
            ? StatusCodes.Status403Forbidden
            : StatusCodes.Status409Conflict;
        Assert.Equal(expectedStatus, Assert.IsType<ObjectResult>(result).StatusCode);
        fixture.BusinessRepository.Verify(
            repo => repo.UpdateTableStatusAsync(
                TableId, It.IsAny<TableStatus>(), It.IsAny<CancellationToken>()),
            Times.Never);
        fixture.ReservationRepository.Verify(
            repo => repo.GetByTableAndDateAsync(
                TableId, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task SettingTableFree_ClosesArrivedReservationsAndLeavesWaitingReservations()
    {
        var arrived = NewReservation(1, ReservationStatus.Arrived);
        var waiting = NewReservation(2, ReservationStatus.Waiting);
        var fixture = CreateFixture("restaurant-admin", TableStatus.Occupied, reservations: [arrived, waiting]);

        var result = await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = TableStatus.Free }, CancellationToken.None);

        Assert.IsType<NoContentResult>(result);
        Assert.Equal(ReservationStatus.Closed, arrived.Status);
        Assert.Null(arrived.SessionToken);
        Assert.Null(arrived.TelegramChatId);
        Assert.Equal(ReservationStatus.Waiting, waiting.Status);
        Assert.Equal("waiting-session", waiting.SessionToken);
        fixture.ReservationRepository.Verify(
            repo => repo.RevokeUnusedTelegramTokensAsync(1, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Once);
        fixture.ReservationRepository.Verify(
            repo => repo.RevokeUnusedTelegramTokensAsync(2, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task SettingAlreadyFreeTable_StillClosesArrivedReservation()
    {
        var arrived = NewReservation(1, ReservationStatus.Arrived);
        var fixture = CreateFixture("restaurant-admin", TableStatus.Free, reservations: [arrived]);

        var result = await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = TableStatus.Free }, CancellationToken.None);

        Assert.IsType<NoContentResult>(result);
        Assert.Equal(ReservationStatus.Closed, arrived.Status);
        fixture.BusinessRepository.Verify(
            repo => repo.UpdateTableStatusAsync(
                TableId, It.IsAny<TableStatus>(), It.IsAny<CancellationToken>()),
            Times.Never);
        fixture.ReservationRepository.Verify(
            repo => repo.GetByTableAndDateAsync(
                TableId, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task SettingAlreadyFreeTable_WithOpenOrderDoesNotCloseReservation()
    {
        var arrived = NewReservation(1, ReservationStatus.Arrived);
        var fixture = CreateFixture(
            "restaurant-admin", TableStatus.Free, hasOpenOrder: true, reservations: [arrived]);

        var result = await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = TableStatus.Free }, CancellationToken.None);

        Assert.Equal(StatusCodes.Status409Conflict, Assert.IsType<ObjectResult>(result).StatusCode);
        Assert.Equal(ReservationStatus.Arrived, arrived.Status);
        fixture.ReservationRepository.Verify(
            repo => repo.GetByTableAndDateAsync(
                TableId, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task ClosedArrivedReservation_AllowsTableInAvailableTables()
    {
        var arrived = NewReservation(1, ReservationStatus.Arrived);
        var fixture = CreateFixture("restaurant-admin", TableStatus.Free, reservations: [arrived]);
        var todayUzbekistan = (DateTime.UtcNow + LocalClock.UzbekistanOffset).Date;
        fixture.ReservationRepository.Setup(repo => repo.IsTableFreeAsync(
                TableId, todayUzbekistan, It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => arrived.Status == ReservationStatus.Closed);

        await fixture.BusinessController.UpdateTableStatus(
            TableId, new UpdateTableStatusRequest { Status = TableStatus.Free }, CancellationToken.None);

        var available = await fixture.ReservationService.GetAvailableTablesAsync(
            BusinessId, todayUzbekistan, 1, CancellationToken.None);

        Assert.Single(available);
        Assert.Equal(TableId, available[0].Id);
    }

    private static CreateReservationRequest CreateReservationRequest() => new()
    {
        BusinessId = BusinessId,
        TableId = TableId,
        BookingDate = (DateTime.UtcNow + LocalClock.UzbekistanOffset).Date,
        CustomerName = "Ali Valiyev",
        CustomerPhone = "+998901234567",
        GuestCount = 2,
    };

    private static Reservation NewReservation(long id, ReservationStatus status) => new()
    {
        Id = id,
        BusinessId = BusinessId,
        TableId = TableId,
        BookingDate = (DateTime.UtcNow + LocalClock.UzbekistanOffset).Date,
        Status = status,
        SessionToken = status == ReservationStatus.Waiting ? "waiting-session" : "arrived-session",
        TelegramChatId = status == ReservationStatus.Arrived ? 12345 : null,
        CreatedAt = DateTime.UtcNow,
    };

    private static ReservationController CreateReservationController(string role, Fixture fixture)
    {
        var controller = new ReservationController(
            fixture.ReservationService,
            fixture.BusinessService,
            new ReservationEnterLimiter(),
            Options.Create(new TelegramOptions()))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = CreateUser(role),
                },
            },
        };
        controller.Request.Headers["X-Owner-Token"] = AccessToken;
        return controller;
    }

    private static Fixture CreateFixture(
        string role,
        TableStatus tableStatus = TableStatus.Occupied,
        bool hasOpenOrder = false,
        List<Reservation>? reservations = null)
    {
        var table = new Table
        {
            Id = TableId,
            BusinessId = BusinessId,
            Name = "Stol 1",
            Capacity = 4,
            Status = tableStatus,
        };
        var owner = new RestaurantOwner
        {
            BusinessId = BusinessId,
            SubscriptionEndsAt = DateTime.UtcNow.AddDays(10),
        };
        var businessRepository = new Mock<IBusinessRepository>();
        businessRepository.Setup(repo => repo.GetTableByIdAsync(TableId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(table);
        businessRepository.Setup(repo => repo.GetTablesByBusinessAsync(BusinessId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Table> { table });
        businessRepository.Setup(repo => repo.GetOwnerByTokenAsync(AccessToken, It.IsAny<CancellationToken>()))
            .ReturnsAsync(role == "restaurant-admin" ? owner : null);
        businessRepository.Setup(repo => repo.GetOwnerByBusinessIdAsync(BusinessId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(owner);
        businessRepository.Setup(repo => repo.GetBusinessByIdAsync(BusinessId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Business { Id = BusinessId, IsActive = true });
        businessRepository.Setup(repo => repo.HasOpenOrderForTableAsync(TableId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(hasOpenOrder);
        businessRepository.Setup(repo => repo.UpdateTableStatusAsync(
                TableId, It.IsAny<TableStatus>(), It.IsAny<CancellationToken>()))
            .Callback<long, TableStatus, CancellationToken>((_, status, _) => table.Status = status)
            .ReturnsAsync(true);

        if (Enum.TryParse<StaffRole>(role, true, out var staffRole))
        {
            businessRepository.Setup(repo => repo.GetStaffByTokenAsync(AccessToken, It.IsAny<CancellationToken>()))
                .ReturnsAsync(new Staff
                {
                    Id = 13,
                    BusinessId = BusinessId,
                    Role = staffRole,
                    IsActive = true,
                });
        }

        var reservationRepository = new Mock<IReservationRepository>();
        var tableReservations = reservations ?? new List<Reservation>();
        reservationRepository.Setup(repo => repo.GetByTableAndDateAsync(
                TableId, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(tableReservations);
        reservationRepository.Setup(repo => repo.GetByIdAsync(
                It.IsAny<long>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((long id, CancellationToken _) => tableReservations.FirstOrDefault(r => r.Id == id));
        reservationRepository.Setup(repo => repo.RevokeUnusedTelegramTokensAsync(
                It.IsAny<long>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        reservationRepository.Setup(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        reservationRepository.Setup(repo => repo.HasActiveForTableOnDateAsync(
                TableId, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        reservationRepository.Setup(repo => repo.GetByCodeAsync(
                It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Reservation?)null);
        reservationRepository.Setup(repo => repo.AddAsync(
                It.IsAny<Reservation>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Reservation reservation, CancellationToken _) =>
            {
                reservation.Id = 55;
                return reservation;
            });

        var businessService = new BusinessService(
            businessRepository.Object,
            NullLogger<BusinessService>.Instance,
            Mock.Of<IAccessTokenIssuer>());
        var reservationService = new ReservationService(
            reservationRepository.Object,
            businessRepository.Object,
            NullLogger<ReservationService>.Instance);
        var authService = new AuthService(
            Mock.Of<IAuthRepository>(),
            businessRepository.Object,
            NullLogger<AuthService>.Instance,
            Mock.Of<IAccessTokenIssuer>());
        var businessController = new BusinessController(
            businessService,
            reservationService,
            authService,
            new AuthLimiter(),
            Options.Create(new SetupKeyOptions()),
            Mock.Of<IWebHostEnvironment>())
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = CreateUser(role),
                },
            },
        };
        businessController.Request.Headers["X-Owner-Token"] = AccessToken;

        return new Fixture(
            businessController,
            businessService,
            reservationService,
            businessRepository,
            reservationRepository);
    }

    private static ClaimsPrincipal CreateUser(string role) =>
        new(new ClaimsIdentity(
            new[]
            {
                new Claim(JwtTokenService.RoleClaim, role),
                new Claim(JwtTokenService.RestaurantIdClaim, BusinessId.ToString()),
            },
            authenticationType: "test",
            nameType: ClaimTypes.Name,
            roleType: JwtTokenService.RoleClaim));

    private sealed record Fixture(
        BusinessController BusinessController,
        BusinessService BusinessService,
        ReservationService ReservationService,
        Mock<IBusinessRepository> BusinessRepository,
        Mock<IReservationRepository> ReservationRepository);
}
