using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using VoiceKassa.Api.Configuration;
using VoiceKassa.Api.Controllers;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class ReservationReleaseTests
{
    [Fact]
    public async Task ReleasingSelfSelectedTableMakesItAvailableAgain()
    {
        var reservation = NewSelfSelectedReservation();
        var reservationRepository = new Mock<IReservationRepository>();
        var businessRepository = new Mock<IBusinessRepository>();
        reservationRepository.Setup(repo => repo.GetByOwnerSessionTokenAsync(
                "owner-token", It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        reservationRepository.Setup(repo => repo.HasActiveTableGuestsAsync(
                reservation.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        reservationRepository.Setup(repo => repo.RevokeUnusedTelegramTokensAsync(
                reservation.Id, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        reservationRepository.Setup(repo => repo.RevokeActiveTableGuestsAsync(
                reservation.Id, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        reservationRepository.Setup(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        reservationRepository.Setup(repo => repo.IsTableFreeAsync(
                reservation.TableId, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => reservation.Status == ReservationStatus.Cancelled);
        businessRepository.Setup(repo => repo.HasOpenOrderForTableAsync(
                reservation.TableId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        businessRepository.Setup(repo => repo.GetTablesByBusinessAsync(
                reservation.BusinessId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Table>
            {
                new()
                {
                    Id = reservation.TableId,
                    BusinessId = reservation.BusinessId,
                    Name = "Stol 1",
                    Capacity = 4,
                    Status = TableStatus.Free,
                },
            });
        var service = CreateService(reservationRepository, businessRepository);

        var result = await service.ReleaseTableSessionAsync("owner-token");
        var availableTables = await service.GetAvailableTablesAsync(
            reservation.BusinessId, DateTime.Today, 1);

        Assert.True(result.Success);
        Assert.Equal(ReservationStatus.Cancelled, reservation.Status);
        Assert.Single(availableTables);
        Assert.Equal(reservation.TableId, availableTables[0].Id);
    }

    [Fact]
    public async Task ReleaseReturnsConflictWhenTableHasOpenOrder()
    {
        var reservationRepository = new Mock<IReservationRepository>();
        var businessRepository = new Mock<IBusinessRepository>();
        SetupOwner(reservationRepository, NewSelfSelectedReservation());
        businessRepository.Setup(repo => repo.HasOpenOrderForTableAsync(
                91, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        var controller = CreateController(reservationRepository, businessRepository);

        var result = await controller.Release(CancellationToken.None);

        AssertConflict(result, "Buyurtma bor");
        reservationRepository.Verify(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task ReleaseReturnsConflictWhenOtherGuestsAreConnected()
    {
        var reservation = NewSelfSelectedReservation();
        var reservationRepository = new Mock<IReservationRepository>();
        var businessRepository = new Mock<IBusinessRepository>();
        SetupOwner(reservationRepository, reservation);
        reservationRepository.Setup(repo => repo.HasActiveTableGuestsAsync(
                reservation.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        businessRepository.Setup(repo => repo.HasOpenOrderForTableAsync(
                reservation.TableId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        var controller = CreateController(reservationRepository, businessRepository);

        var result = await controller.Release(CancellationToken.None);

        AssertConflict(result, "Do'stlaringiz ulangan");
        Assert.Equal(ReservationStatus.Arrived, reservation.Status);
        reservationRepository.Verify(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task ReleasingPrebookedReservationDoesNotCancelIt()
    {
        var reservation = NewSelfSelectedReservation();
        reservation.CustomerName = "Mijoz";
        reservation.CustomerPhone = "+998901234567";
        var reservationRepository = new Mock<IReservationRepository>();
        var businessRepository = new Mock<IBusinessRepository>();
        SetupOwner(reservationRepository, reservation);
        var service = CreateService(reservationRepository, businessRepository);

        var result = await service.ReleaseTableSessionAsync("owner-token");

        Assert.True(result.Success);
        Assert.Equal(ReservationStatus.Arrived, reservation.Status);
        Assert.Equal("owner-token", reservation.SessionToken);
        reservationRepository.Verify(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task ReleasingGuestTokenRevokesOnlyThatGuest()
    {
        var reservationRepository = new Mock<IReservationRepository>();
        reservationRepository.Setup(repo => repo.GetByOwnerSessionTokenAsync(
                "guest-token", It.IsAny<CancellationToken>()))
            .ReturnsAsync((Reservation?)null);
        reservationRepository.Setup(repo => repo.RevokeTableGuestTokenAsync(
                "guest-token", It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        var service = CreateService(
            reservationRepository,
            new Mock<IBusinessRepository>());

        var result = await service.ReleaseTableSessionAsync("guest-token");

        Assert.True(result.Success);
        reservationRepository.Verify(repo => repo.RevokeTableGuestTokenAsync(
            "guest-token", It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Once);
        reservationRepository.Verify(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    private static Reservation NewSelfSelectedReservation() => new()
    {
        Id = 42,
        BusinessId = 7,
        TableId = 91,
        SessionToken = "owner-token",
        Status = ReservationStatus.Arrived,
    };

    private static void SetupOwner(
        Mock<IReservationRepository> repository, Reservation reservation) =>
        repository.Setup(repo => repo.GetByOwnerSessionTokenAsync(
                "owner-token", It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);

    private static ReservationService CreateService(
        Mock<IReservationRepository> reservationRepository,
        Mock<IBusinessRepository> businessRepository) =>
        new(
            reservationRepository.Object,
            businessRepository.Object,
            NullLogger<ReservationService>.Instance);

    private static ReservationController CreateController(
        Mock<IReservationRepository> reservationRepository,
        Mock<IBusinessRepository> businessRepository)
    {
        var controller = new ReservationController(
            CreateService(reservationRepository, businessRepository),
            new BusinessService(
                businessRepository.Object,
                NullLogger<BusinessService>.Instance,
                Mock.Of<IAccessTokenIssuer>()),
            new ReservationEnterLimiter(),
            Options.Create(new TelegramOptions()))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext(),
            },
        };
        controller.HttpContext.Request.Headers["X-Table-Token"] = "owner-token";
        return controller;
    }

    private static void AssertConflict(IActionResult result, string message)
    {
        var conflict = Assert.IsType<ConflictObjectResult>(result);
        var error = conflict.Value!.GetType().GetProperty("error")!.GetValue(conflict.Value);
        Assert.Equal(message, error);
    }
}
