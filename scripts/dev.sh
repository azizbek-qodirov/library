#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
build_dir=$(mktemp -d)
pids=()
names=()

cleanup() {
    if [[ -n "${pids[*]:-}" ]]; then
        kill "${pids[@]}" 2>/dev/null || true
        wait "${pids[@]}" 2>/dev/null || true
    fi
    rm -rf "$build_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for tool in go node; do
    if ! command -v "$tool" >/dev/null 2>&1; then
        echo "Missing $tool. Install Go 1.26.11+ and Node.js 22+, then reopen your terminal." >&2
        exit 1
    fi
done

for app in frontend librarian; do
    if [[ ! -f "$app/node_modules/vite/bin/vite.js" ]]; then
        echo "Run npm ci in $app first." >&2
        exit 1
    fi
done

exe_suffix=''
if [[ "$(go env GOOS)" == windows ]]; then
    exe_suffix='.exe'
fi

echo "Building library service (the first build may download Go dependencies)..."
(cd backend/library-service && go build -o "$build_dir/library-service$exe_suffix" ./cmd)
echo "Building API gateway..."
(cd backend/api-gateway && go build -o "$build_dir/api-gateway$exe_suffix" .)

echo "Starting services. PostgreSQL and MinIO must already be running."
(cd backend/library-service && exec "$build_dir/library-service$exe_suffix") &
pids+=("$!")
names+=("Library service")
(cd backend/api-gateway && exec "$build_dir/api-gateway$exe_suffix") &
pids+=("$!")
names+=("API gateway")
(cd frontend && exec node node_modules/vite/bin/vite.js --port 5173 --strictPort) &
pids+=("$!")
names+=("Public catalog")
(cd librarian && exec node node_modules/vite/bin/vite.js --port 5174 --strictPort) &
pids+=("$!")
names+=("Librarian panel")

echo "Catalog: http://localhost:5173"
echo "Librarian: http://localhost:5174"
echo "Press Ctrl+C to stop all four services."

# macOS ships Bash 3.2, which does not support wait -n.
while :; do
    for i in "${!pids[@]}"; do
        if ! kill -0 "${pids[$i]}" 2>/dev/null; then
            status=0
            wait "${pids[$i]}" || status=$?
            echo "${names[$i]} stopped (exit $status). Stopping the other services." >&2
            # A development server exiting successfully still stops the stack unexpectedly.
            if (( status == 0 )); then status=1; fi
            exit "$status"
        fi
    done
    sleep 1
done
