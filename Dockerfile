# One image serves both the API and the React app.
# Data (SQLite database + photos) lives in /data: mount a volume there.

FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build -- --outDir /out/wwwroot

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY server/FamilyTree.Api/FamilyTree.Api.csproj server/FamilyTree.Api/
RUN dotnet restore server/FamilyTree.Api/FamilyTree.Api.csproj
COPY server/FamilyTree.Api/ server/FamilyTree.Api/
RUN dotnet publish server/FamilyTree.Api/FamilyTree.Api.csproj -c Release -o /out/app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /out/app ./
COPY --from=web /out/wwwroot ./wwwroot
ENV ASPNETCORE_HTTP_PORTS=8080 \
    Storage__DataDir=/data \
    Proxy__TrustAll=true
VOLUME /data
EXPOSE 8080
USER app
ENTRYPOINT ["dotnet", "FamilyTree.Api.dll"]
