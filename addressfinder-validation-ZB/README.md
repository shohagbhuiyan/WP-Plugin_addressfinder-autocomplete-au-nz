# AddressFinder Autocomplete (ZB)

Commerce7/React-friendly AddressFinder integration for WordPress checkouts.

## Features
- AU API key stored in WP settings.
- Field selectors for: address, address2 (optional), suburb, state, postcode.
- React/Vue controlled-input updates via `updateReactField()`.
- Lazy loads AddressFinder; short MutationObserver; focus-based binding.
- Observer stops as soon as the first widget is created.

## Setup
1. Upload folder to `wp-content/plugins/addressfinder-validation-zb/`.
2. Activate the plugin.
3. Go to **Settings → AddressFinder**:
   - Paste your **AU API key**.
   - Set selectors. For Commerce7, defaults are:
     - Address: `input[name="address"]`
     - Suburb: `input[name="suburb"]`
     - State: `input[name="state"]`
     - Postcode: `input[name="zipCode"]`
     - If your IDs contain colons, use attribute selectors like `[id="c7-:rc:-address"]`.

## Notes
- Ensure your domain is allow-listed in the AddressFinder dashboard.
- To re-run binding after a UI re-render: `window.initAddressFinder && window.initAddressFinder();`