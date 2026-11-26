# API va unga bog'liq loyihalarni .NET 8 SDK bilan yig'amiz.
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish "src/VoiceKassa.Api/VoiceKassa.Api.csproj" -c Release -o /app/publish /p:UseAppHost=false

# Ishga tushirish uchun yengil .NET 8 ASP.NET image ishlatiladi.
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish .
# API frontend fayllarini /app/../../frontend yo'lidan topadi.
COPY frontend /frontend
# Healthcheck HTTP so'rovini yuborishi uchun curl o'rnatamiz.
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
ENV ASPNETCORE_URLS=http://+:8080
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
USER app
ENTRYPOINT ["dotnet", "VoiceKassa.Api.dll"]
