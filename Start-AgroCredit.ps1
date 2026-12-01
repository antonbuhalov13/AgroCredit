$ErrorActionPreference = 'Stop'

Push-Location -LiteralPath $PSScriptRoot
try {
    docker compose --env-file ./backend/.env up -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось запустить PostgreSQL. Проверьте Docker Desktop.' }

    Set-Location -LiteralPath (Join-Path $PSScriptRoot 'backend')

    $warmupRequest = @'
if (process.env.DATASET_KIND === 'synthetic' && process.env.EXPLANATION_MODE === 'hybrid') {
    const { OLLAMA_MODEL_OPTIONS } = await import('../analytics/analytics/ollama-provider.mjs');
    console.log(JSON.stringify({
        model: 'qwen3.5:4b-q4_K_M',
        prompt: '',
        keep_alive: '5m',
        stream: false,
        options: OLLAMA_MODEL_OPTIONS,
    }));
}
'@
    $warmupBody = $warmupRequest | node --env-file=.env --input-type=module -
    if ($LASTEXITCODE -ne 0) {
        Write-Warning 'Не удалось подготовить прогрев Ollama. AgroCredit продолжит запуск.'
    }
    elseif ($warmupBody) {
        Write-Host 'Загрузка модели Ollama...'
        try {
            $warmup = Invoke-RestMethod -Uri 'http://127.0.0.1:11437/api/generate' `
                -Method Post -ContentType 'application/json' -Body $warmupBody -TimeoutSec 60
            if ($warmup.done_reason -ne 'load') {
                throw 'Ollama не подтвердила загрузку модели.'
            }
            Write-Host 'Модель Ollama готова.'
        }
        catch {
            Write-Warning "Прогрев Ollama не выполнен. При необходимости AgroCredit покажет шаблонное пояснение. $($_.Exception.Message)"
        }
    }

    node --env-file=.env -e "const port = Number(process.env.PORT || 3000); require('./server/app').listen(port, '127.0.0.1', () => console.log('AgroCredit: http://127.0.0.1:' + port + '/index.html?mode=api'));"
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось запустить backend.' }
}
finally {
    Pop-Location
}
