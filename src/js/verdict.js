// Pure logic for the ISP test. This file is CommonJS so that Jest can load it
// without a transform; webpack bundles it either way.

// Each check fetches a host that is only reachable over a route that a
// validating network drops. 'pass' means the route was dropped (the fetch
// failed or timed out). 'fail' means the host loaded.
const CHECKS = ['rov', 'aspa']
const OUTCOMES = ['pass', 'fail']

// Overall result from the two checks: 'success', 'partial' or 'failure'.
function classify({ rov, aspa }) {
  if (rov === 'pass' && aspa === 'pass') return 'success'
  if (rov === 'fail' && aspa === 'fail') return 'failure'
  return 'partial'
}

// Parses the ?mock= query parameter, which forces test outcomes so that every
// result state can be seen from any network. It is ignored in production.
//
//   ?mock=rov:pass,aspa:fail   force both checks
//   ?mock=aspa:pass            force one check and run the other for real
//   ?mock=warp                 show the Cloudflare WARP result
//   ?mock=error                show the error result
//
// Returns null when there is no usable mock value.
function parseMock(search) {
  const value = new URLSearchParams(search).get('mock')
  if (!value) return null

  if (value === 'warp') return { warp: true }
  if (value === 'error') return { error: true }

  const mock = {}

  value.split(',').forEach(part => {
    const [check, outcome] = part.split(':')
    if (CHECKS.includes(check) && OUTCOMES.includes(outcome)) {
      mock[check] = outcome
    }
  })

  return Object.keys(mock).length ? mock : null
}

// /cdn-cgi/trace reports warp=off, warp=on or warp=plus. Anything else, such as
// the 404 page that local development returns for that path, is not WARP.
function isWARP(trace) {
  return /^warp=(on|plus)$/m.test(trace || '')
}

module.exports = { classify, parseMock, isWARP }
