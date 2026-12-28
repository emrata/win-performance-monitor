# Performance Monitor development guidelines

## Architecture

- Keep application code organized by responsibility. Use `src/web/` for the dashboard and graphics benchmark scene, `src/server/` for HTTP, monitoring and benchmark coordination, and `src/hardware/` for the Windows hardware readers.
- Keep `Setup.cmd` and `Start.cmd` at the repository root and supporting installation, build and startup scripts in `scripts/`.
- Keep third-party binaries, generated executables and machine-specific settings in the Git-ignored `runtime/` directory.
- Prefer the current lightweight stack of plain HTML, CSS and JavaScript, the Node.js standard library, and C# hardware readers. Introduce a dependency only when it provides a clear benefit.

## Implementation

- Favor straightforward, readable code with clear responsibilities and minimal indirection. Reuse existing functionality when it fits.
- Keep monitoring overhead low. Avoid unnecessary processes, repeated hardware reads, full-page refreshes and avoidable DOM rebuilds.
- Preserve the shared monitoring cadence across the server and hardware readers.
- Preserve local-network behavior and existing access checks. Keep hardware reads and performance tests on the monitored PC.
- Preserve NVIDIA low-power behavior. Query detailed NVIDIA sensors only when the GPU is active or a manual reading has been requested.
- Keep the web server unprivileged. Advanced sensor access uses the dedicated reader process.

## Maintenance

- Keep source code, interface text and documentation in English.
- Keep the README aligned with the actual directory structure, dependencies, setup instructions, and supported features.
- Verify changes through the normal application entry point and affected local or network workflows. Rebuild and verify hardware readers when their source or dependencies change.
