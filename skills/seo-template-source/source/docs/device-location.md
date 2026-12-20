## Foreground location

Declare `capabilities: [{ scope: "location", purpose: "Show your current position." }]`
in `lib/app-definition/definition.ts`. The generator preserves this declaration in
the build manifest; publishing it requires the normal capability approval.
After a person clicks the page's location button, call
`window.KylonBridge.device.location.getCurrent({ accuracy: "precise", timeoutMs: 15000 })`.
The position contains `latitude`, `longitude`, `accuracyM` and `timestamp`.
Load the platform-served bridge (the layout already does). Wait for `kylon:bridge-ready`
if it has not installed yet; do not implement another bridge or call browser
geolocation directly while inside Kylon. Kylon shows the consent prompt and then
the system asks for permission. Handle `unsupported`, `not_declared`, `denied_by_user`,
`denied_by_os`, `unavailable`, `timeout` and `invalid_params` separately.
A draft preview does not offer real location. Do not describe unsupported access
as the person having denied permission, or tell them a draft can verify real fixes.
