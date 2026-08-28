/**
 * DeepSeek Harness host half for APISwitch.
 *
 * APISwitch remains an independently managed loopback process.  Keeping the
 * host half side-effect free prevents Harness startup from unexpectedly
 * installing Python dependencies; the bundled start-plugin.ps1 script is
 * idempotent and is the supported gateway lifecycle entry point.
 */
const name = "apiswitch-deepseek-harness";
const inject = [];
function apply() {}
export { apply, inject, name };
