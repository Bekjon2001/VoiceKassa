using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;
using Xunit;

namespace VoiceKassa.Api.Tests;

public class TelegramSessionRecoveryTests
{
    [Fact]
    public async Task LinkToken_IsSingleUse_AndOnlyItsHashIsStored()
    {
        var reservation = new Reservation
        {
            Id = 17,
            SessionToken = "table-session",
            Status = ReservationStatus.Arrived,
        };
        TelegramLinkToken? savedToken = null;
        var repository = new Mock<IReservationRepository>();
        repository.Setup(repo => repo.GetByOwnerSessionTokenAsync("table-session", It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.AddTelegramLinkTokenAsync(
                It.IsAny<TelegramLinkToken>(), It.IsAny<CancellationToken>()))
            .Callback<TelegramLinkToken, CancellationToken>((token, _) => savedToken = token)
            .ReturnsAsync((TelegramLinkToken token, CancellationToken _) => token);
        repository.Setup(repo => repo.LinkTelegramChatAsync(
                It.IsAny<string>(), It.IsAny<long>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns((string hash, long chatId, DateTime now, CancellationToken _) =>
            {
                if (savedToken is null || savedToken.TokenHash != hash ||
                    savedToken.Purpose != "link" || savedToken.UsedAt is not null ||
                    savedToken.ExpiresAt <= now)
                    return Task.FromResult<Reservation?>(null);

                savedToken.UsedAt = now;
                reservation.TelegramChatId = chatId;
                return Task.FromResult<Reservation?>(reservation);
            });
        var service = CreateService(repository);

        var payload = await service.CreateTelegramLinkTokenAsync("table-session");

        Assert.NotNull(payload);
        Assert.Matches("^[A-Za-z0-9_-]{43}$", payload);
        Assert.NotNull(savedToken);
        Assert.Equal(64, savedToken.TokenHash.Length);
        Assert.NotEqual(payload, savedToken.TokenHash);
        Assert.Same(reservation, await service.LinkTelegramChatAsync(payload, 12345));
        Assert.Null(await service.LinkTelegramChatAsync(payload, 12345));
    }

    [Fact]
    public async Task LinkToken_GuestSessionCannotLinkReservationOwnerTelegram()
    {
        var reservation = new Reservation { Id = 17, Status = ReservationStatus.Arrived };
        var repository = new Mock<IReservationRepository>();
        repository.Setup(repo => repo.GetBySessionTokenAsync("guest-session", It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.GetByOwnerSessionTokenAsync("guest-session", It.IsAny<CancellationToken>()))
            .ReturnsAsync((Reservation?)null);
        var service = CreateService(repository);

        var token = await service.CreateTelegramLinkTokenAsync("guest-session");

        Assert.Null(token);
        repository.Verify(repo => repo.AddTelegramLinkTokenAsync(
            It.IsAny<TelegramLinkToken>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task RecoveryToken_ExpiredTokenIsRejected()
    {
        var reservation = new Reservation { Id = 18, Status = ReservationStatus.Arrived };
        TelegramLinkToken? savedToken = null;
        var repository = new Mock<IReservationRepository>();
        repository.Setup(repo => repo.GetActiveByTelegramChatIdAsync(12345, It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.AddTelegramLinkTokenAsync(
                It.IsAny<TelegramLinkToken>(), It.IsAny<CancellationToken>()))
            .Callback<TelegramLinkToken, CancellationToken>((token, _) => savedToken = token)
            .ReturnsAsync((TelegramLinkToken token, CancellationToken _) => token);
        repository.Setup(repo => repo.RecoverTelegramSessionAsync(
                It.IsAny<string>(), It.IsAny<string>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns((string hash, string _, DateTime now, CancellationToken _) =>
                Task.FromResult<Reservation?>(savedToken is not null &&
                    savedToken.TokenHash == hash &&
                    savedToken.UsedAt is null &&
                    savedToken.ExpiresAt > now
                        ? reservation
                        : null));
        var service = CreateService(repository);

        var (_, token) = await service.CreateTelegramRecoveryTokenAsync(12345);
        Assert.NotNull(token);
        savedToken!.ExpiresAt = DateTime.UtcNow.AddSeconds(-1);

        Assert.Null(await service.RecoverByTelegramTokenAsync(token));
    }

    [Fact]
    public async Task RecoveryToken_RotatesSessionAndCannotBeReused()
    {
        var reservation = new Reservation
        {
            Id = 19,
            SessionToken = "old-session",
            Status = ReservationStatus.Arrived,
        };
        TelegramLinkToken? savedToken = null;
        var repository = new Mock<IReservationRepository>();
        repository.Setup(repo => repo.GetActiveByTelegramChatIdAsync(12345, It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.GetBySessionTokenAsync(
                It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Returns((string sessionToken, CancellationToken _) =>
                Task.FromResult<Reservation?>(reservation.SessionToken == sessionToken ? reservation : null));
        repository.Setup(repo => repo.AddTelegramLinkTokenAsync(
                It.IsAny<TelegramLinkToken>(), It.IsAny<CancellationToken>()))
            .Callback<TelegramLinkToken, CancellationToken>((token, _) => savedToken = token)
            .ReturnsAsync((TelegramLinkToken token, CancellationToken _) => token);
        repository.Setup(repo => repo.RecoverTelegramSessionAsync(
                It.IsAny<string>(), It.IsAny<string>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns((string hash, string newSession, DateTime now, CancellationToken _) =>
            {
                if (savedToken is null || savedToken.TokenHash != hash ||
                    savedToken.Purpose != "recover" || savedToken.UsedAt is not null ||
                    savedToken.ExpiresAt <= now || reservation.Status is ReservationStatus.Closed or ReservationStatus.Cancelled)
                    return Task.FromResult<Reservation?>(null);

                savedToken.UsedAt = now;
                reservation.SessionToken = newSession;
                return Task.FromResult<Reservation?>(reservation);
            });
        var service = CreateService(repository);

        var (_, token) = await service.CreateTelegramRecoveryTokenAsync(12345);
        Assert.NotNull(token);

        var response = await service.RecoverByTelegramTokenAsync(token);

        Assert.NotNull(response);
        Assert.NotEqual("old-session", response.SessionToken);
        Assert.Equal(reservation.SessionToken, response.SessionToken);
        Assert.Null(await service.GetBySessionTokenAsync("old-session"));
        Assert.Same(reservation, await service.GetBySessionTokenAsync(response.SessionToken));
        Assert.Null(await service.RecoverByTelegramTokenAsync(token));
    }

    [Fact]
    public async Task RecoveryToken_ClosedReservationIsRejected()
    {
        var reservation = new Reservation
        {
            Id = 20,
            SessionToken = "old-session",
            Status = ReservationStatus.Arrived,
        };
        TelegramLinkToken? savedToken = null;
        var repository = new Mock<IReservationRepository>();
        repository.Setup(repo => repo.GetActiveByTelegramChatIdAsync(12345, It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.AddTelegramLinkTokenAsync(
                It.IsAny<TelegramLinkToken>(), It.IsAny<CancellationToken>()))
            .Callback<TelegramLinkToken, CancellationToken>((token, _) => savedToken = token)
            .ReturnsAsync((TelegramLinkToken token, CancellationToken _) => token);
        repository.Setup(repo => repo.RecoverTelegramSessionAsync(
                It.IsAny<string>(), It.IsAny<string>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns((string hash, string _, DateTime _, CancellationToken _) =>
                Task.FromResult<Reservation?>(savedToken is not null &&
                    savedToken.TokenHash == hash &&
                    reservation.Status is not (ReservationStatus.Closed or ReservationStatus.Cancelled)
                        ? reservation
                        : null));
        var service = CreateService(repository);

        var (_, token) = await service.CreateTelegramRecoveryTokenAsync(12345);
        Assert.NotNull(token);
        reservation.Status = ReservationStatus.Closed;

        Assert.Null(await service.RecoverByTelegramTokenAsync(token));
        Assert.Equal("old-session", reservation.SessionToken);
    }

    [Fact]
    public async Task ClosingReservation_ClearsTelegramChatAndRevokesUnusedTokens()
    {
        var reservation = new Reservation
        {
            Id = 21,
            Status = ReservationStatus.Arrived,
            TelegramChatId = 987654321,
        };
        var repository = new Mock<IReservationRepository>();
        repository.Setup(repo => repo.GetByIdAsync(21, It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.RevokeUnusedTelegramTokensAsync(
                21, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        repository.Setup(repo => repo.RevokeActiveTableGuestsAsync(
                21, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        repository.Setup(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        var service = CreateService(repository);

        await service.CloseReservationAsync(21);

        Assert.Equal(ReservationStatus.Closed, reservation.Status);
        Assert.Null(reservation.TelegramChatId);
        repository.Verify(repo => repo.RevokeUnusedTelegramTokensAsync(
            21, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Once);
        repository.Verify(repo => repo.RevokeActiveTableGuestsAsync(
            21, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CancellingReservation_ClearsTelegramChatAndRevokesUnusedTokens()
    {
        var reservation = new Reservation
        {
            Id = 22,
            BusinessId = 7,
            TableId = 91,
            Status = ReservationStatus.Arrived,
            TelegramChatId = 987654321,
        };
        var repository = new Mock<IReservationRepository>();
        var businessRepository = new Mock<IBusinessRepository>();
        businessRepository.Setup(repo => repo.GetTableByIdAsync(91, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Table?)null);
        repository.Setup(repo => repo.GetByIdAsync(22, It.IsAny<CancellationToken>()))
            .ReturnsAsync(reservation);
        repository.Setup(repo => repo.RevokeUnusedTelegramTokensAsync(
                22, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        repository.Setup(repo => repo.RevokeActiveTableGuestsAsync(
                22, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        repository.Setup(repo => repo.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        var service = new ReservationService(
            repository.Object, businessRepository.Object, NullLogger<ReservationService>.Instance);

        var (success, _, _) = await service.CancelAsync(22, 7);

        Assert.True(success);
        Assert.Equal(ReservationStatus.Cancelled, reservation.Status);
        Assert.Null(reservation.TelegramChatId);
        repository.Verify(repo => repo.RevokeUnusedTelegramTokensAsync(
            22, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Once);
        repository.Verify(repo => repo.RevokeActiveTableGuestsAsync(
            22, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    private static ReservationService CreateService(Mock<IReservationRepository> repository) =>
        new(repository.Object, Mock.Of<IBusinessRepository>(), NullLogger<ReservationService>.Instance);
}
