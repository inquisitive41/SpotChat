$containers = docker ps -a -q --filter "ancestor=postgis/postgis"
if ($containers) {
    Write-Host "Starting existing postgis containers..."
    docker start $containers
} else {
    Write-Host "No postgis container found. Creating a new one..."
    docker run --name spotchat-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres -d postgis/postgis
}
