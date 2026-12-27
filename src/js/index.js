import './vendor/sortable.min.js'
import 'focus-visible-polyfill'
import { classify, parseMock, isWARP } from './verdict.js'

const svgCheck = '<svg viewBox="0 0 16 16"><path d="M2.5 8.5l3.5 3.5l8 -8"/></svg>'
const svgTimes = '<svg viewBox="0 0 16 16"><path d="M3 3l10 10m-10 0l10 -10"/></svg>'

// How long to wait for a host on an invalid route before deciding that the
// route was dropped.
const PROBE_TIMEOUT_MS = 2 * 1000

const ENDPOINTS = {
  valid: 'https://valid.rpki.isbgpsafeyet.com',
  rov: 'https://invalid.rpki.isbgpsafeyet.com',
  aspa: 'https://aspa-invalid.rpki.cloudflare.com'
}

// The two checks, in the order they are shown. The host for each check is only
// reachable over a route that a validating network drops.
const CHECKS = {
  rov: {
    name: 'Origin validation (RPKI ROV)',
    pass: 'dropped a route with an invalid origin',
    fail: 'accepted a route with an invalid origin',
    detailsPass: 'correctly rejected prefixes with an invalid origin',
    detailsFail: 'incorrectly accepted prefixes with an invalid origin'
  },
  aspa: {
    name: 'Path validation (ASPA)',
    pass: 'dropped a route with an invalid path',
    fail: 'accepted a route with an invalid path',
    detailsPass: 'correctly rejected prefixes with an invalid path',
    detailsFail: 'incorrectly accepted prefixes with an invalid path'
  }
}

const SHARE_TEXT = 'Check out https://isbgpsafeyet.com to see if your ISP implements BGP in a safe way or if it leaves the Internet vulnerable to route hijacks and leaks.'

// The Worker injects ENVIRONMENT into the page. The ?mock= override is only
// allowed outside production.
const MOCK_ENABLED = typeof ENVIRONMENT === 'string' && ENVIRONMENT !== 'production'

const detailsMark = outcome => outcome === 'pass'
  ? `<i pass><i>${ svgCheck }</i></i>`
  : `<i fail><i>${ svgTimes }</i></i>`

const detailsHTML = checks => {
  const sections = [
    `fetch ${ ENDPOINTS.valid }\n  ${ detailsMark('pass') }correctly accepted valid prefixes`
  ]

  Object.keys(CHECKS).forEach(check => {
    const outcome = checks[check]
    const text = outcome === 'pass' ? CHECKS[check].detailsPass : CHECKS[check].detailsFail
    sections.push(`fetch ${ ENDPOINTS[check] }\n  ${ detailsMark(outcome) }${ text }`)
  })

  return sections.join('\n\n')
}

const setupShowAllUpdatesToggle = () => {
  const updates = document.querySelector('[data-js-updates]')
  const button = document.querySelector('[data-js-toggle-show-all-updates]')

  if (!updates || !button) return

  button.addEventListener('click', () => {
    if (updates.getAttribute('data-show-all') === 'true') {
      updates.setAttribute('data-show-all', 'false')
      button.textContent = '＋ Show all'
      requestAnimationFrame(() => {
        window.scrollTo(0, 0)
        updates.closest('.Column').scrollIntoView(true)
      })
    } else {
      updates.setAttribute('data-show-all', 'true')
      button.textContent = '－ Show fewer'
    }
  })
}

const setupShowAllRowsToggle = () => {
  const table = document.querySelector('[data-js-table]')
  const button = document.querySelector('[data-js-toggle-show-all-rows]')

  if (!table || !button) return

  const tableSummary = document.querySelector('[data-js-table-summary]')
  const majorCount = table.querySelectorAll('tr[data-is-major="true"]').length

  button.addEventListener('click', () => {
    if (table.getAttribute('data-show-all-rows') === 'false') {
      table.setAttribute('data-show-all-rows', 'true')
      button.textContent = '－ Show fewer'
      tableSummary.textContent = 'Displaying all operators'
    } else {
      table.setAttribute('data-show-all-rows', 'false')
      button.textContent = '＋ Show all'
      tableSummary.textContent = `Displaying ${ majorCount } major operators`
    }
  })
}

const setupASNColumnToggle = () => {
  const table = document.querySelector('[data-js-table]')
  const button = document.querySelector('[data-js-toggle-asn-column]')

  if (!button) return

  button.addEventListener('click', () => {
    if (table.getAttribute('data-hide-asn-column') === 'true') {
      table.setAttribute('data-hide-asn-column', 'false')
      button.textContent = '－ Hide ASN column'
    } else {
      table.setAttribute('data-hide-asn-column', 'true')
      button.textContent = '＋ Show ASN column'
    }
  })
}

const initTesting = () => {
  const button = document.querySelector('[data-js-test]')
  const el = document.querySelector('[data-js-test-results]')

  if (!button || !el) return

  const render = ({ type, label, message, tweet, checks }) => {
    if (type === 'running') {
      button.setAttribute('disabled', '')
    } else {
      button.removeAttribute('disabled', '')
    }

    el.setAttribute('data-type', type)
    el.setAttribute('data-label', label || type)
    el.innerHTML = ''

    const messageEl = document.createElement('span')
    messageEl.textContent = message
    el.appendChild(messageEl)

    if (tweet) {
      messageEl.textContent += ' '
      const tweetWrapper = document.createElement('span')
      tweetWrapper.className = 'Markdown'
      const tweetLink = document.createElement('a')
      tweetLink.href = `https://twitter.com/intent/tweet/?via=Cloudflare&text=${ encodeURIComponent(tweet) }`
      tweetLink.innerHTML = 'Tweet&nbsp;this&nbsp;→'
      tweetWrapper.appendChild(tweetLink)
      el.appendChild(tweetWrapper)
    }

    if (checks) {
      const list = document.createElement('ul')
      list.className = 'Test--checks'

      Object.keys(CHECKS).forEach(check => {
        const outcome = checks[check]

        const item = document.createElement('li')
        item.setAttribute('data-outcome', outcome)

        const icon = document.createElement('i')
        icon.innerHTML = outcome === 'pass' ? svgCheck : svgTimes
        item.appendChild(icon)

        const text = document.createElement('span')
        const name = document.createElement('strong')
        name.textContent = CHECKS[check].name
        text.appendChild(name)
        text.appendChild(document.createTextNode(` ${ CHECKS[check][outcome] }`))
        item.appendChild(text)

        list.appendChild(item)
      })

      el.appendChild(list)

      const details = document.createElement('details')
      const summary = document.createElement('summary')
      const pre = document.createElement('pre')

      details.appendChild(summary)
      details.appendChild(pre)

      summary.textContent = 'Details'
      pre.innerHTML = detailsHTML(checks)

      el.appendChild(details)
    }
  }

  const getISPInfo = (data, forTweet) => {
    if (!data || data.asn === 0) return ' '

    if (data.name && data.name !== '') {
      if (forTweet) {
        for (var i=0; i < ISP_TWITTER.length; i++){
          if (ISP_TWITTER[i].asn === data.asn.toString()){
            const twitterUsername = `@${ ISP_TWITTER[i].handle }`
            return `, ${ twitterUsername } (AS${ data.asn }), `
          }
        }
      }

      return ` (${ data.name }, AS${ data.asn }) `
    }

    return ` (AS${ data.asn }) `
  }

  const renderWARP = mocked => {
    render({
      type: 'warp',
      label: withMockLabel('not tested', mocked),
      message: 'You are using Cloudflare WARP, so this test would measure Cloudflare’s network instead of your ISP’s. Turn WARP off and run the test again.'
    })
  }

  const renderError = mocked => {
    render({
      type: 'error',
      label: withMockLabel('error', mocked),
      message: 'An error occurred trying to conduct the test. Please try again.'
    })
  }

  const withMockLabel = (label, mocked) => mocked ? `${ label } (mocked)` : label

  const renderResult = (data, checks, mocked) => {
    const isp = getISPInfo(data)
    const ispForTweet = getISPInfo(data, true)
    const type = classify(checks)

    if (type === 'success') {
      return render({
        type,
        checks,
        label: withMockLabel('success', mocked),
        message: `Your ISP${ isp }implements BGP safely. It drops routes with an invalid origin and routes with an invalid path.`,
        tweet: `My Internet provider${ ispForTweet }implements BGP safely! ${ SHARE_TEXT }`
      })
    }

    if (type === 'failure') {
      return render({
        type,
        checks,
        label: withMockLabel('failure', mocked),
        message: `Your ISP${ isp }does not implement BGP safely. It accepts routes with an invalid origin and routes with an invalid path. It should be using RPKI to protect the Internet from BGP hijacks and route leaks.`,
        tweet: `Unfortunately, my Internet provider${ ispForTweet }does NOT implement BGP safely. ${ SHARE_TEXT }`
      })
    }

    if (checks.rov === 'pass') {
      return render({
        type,
        checks,
        label: withMockLabel('partially safe', mocked),
        message: `Your ISP${ isp }only partly implements BGP safely. It drops routes with an invalid origin, but it accepts routes with an invalid path. It should also be using ASPA to protect the Internet from forged-origin hijacks and route leaks.`,
        tweet: `My Internet provider${ ispForTweet }checks where BGP routes come from, but not the path they took. ${ SHARE_TEXT }`
      })
    }

    render({
      type,
      checks,
      label: withMockLabel('partially safe', mocked),
      message: `Your ISP${ isp }only partly implements BGP safely. It drops routes with an invalid path, but it accepts routes with an invalid origin. It should also be using RPKI origin validation to protect the Internet from BGP hijacks.`,
      tweet: `My Internet provider${ ispForTweet }checks the path BGP routes took, but not where they come from. ${ SHARE_TEXT }`
    })
  }

  // Resolves to 'fail' if the host loads, which means the invalid route was
  // accepted, and to 'pass' if the request fails.
  const reachability = request => request
    .then(response => response.json())
    .then(() => 'fail', () => 'pass')

  // A dropped route usually shows up as a request that hangs, so a request that
  // has not finished after the timeout counts as a pass.
  const withTimeout = outcome => new Promise(resolve => {
    setTimeout(() => resolve('pass'), PROBE_TIMEOUT_MS)
    outcome.then(resolve)
  })

  const runTest = () => {
    const mock = MOCK_ENABLED ? parseMock(window.location.search) : null
    const mocked = !!mock

    const uid = Math.floor((Math.random() * 10e10)).toString(16)

    // A relative URL keeps this request on the page's own origin, so it also
    // works on staging. Local development has no /cdn-cgi/trace, and a failed
    // trace only means that WARP is not detected.
    const traceFetch = fetch('/cdn-cgi/trace')
      .then(response => response.ok ? response.text() : '')
      .catch(() => '')

    const validFetch = fetch(`${ ENDPOINTS.valid }/${ uid }`)
    const rov = reachability(fetch(`${ ENDPOINTS.rov }/${ uid }`))
    const aspa = reachability(fetch(`${ ENDPOINTS.aspa }/${ uid }`))

    render({
      type: 'running',
      message: 'Running test...'
    })

    traceFetch
      .then(trace => {
        if (mock && mock.error) throw new Error('mocked error')

        if ((mock && mock.warp) || isWARP(trace)) {
          return renderWARP(mocked)
        }

        return validFetch
          .then(response => response.json())
          .then(data => {
            // The timeouts start once the valid host has answered, so a slow
            // connection gets the same allowance on every request.
            return Promise.all([withTimeout(rov), withTimeout(aspa)])
              .then(outcomes => {
                const checks = { rov: outcomes[0], aspa: outcomes[1] }

                // The valid host flags networks on its manual blackhole list.
                // As before, these never pass the origin validation check.
                if (data.blackholed) checks.rov = 'fail'

                if (mock) Object.assign(checks, mock)

                renderResult(data, checks, mocked)
              })
          })
      })
      .catch(() => renderError(mocked))
  }

  button.addEventListener('click', () => runTest())
}

const initDiagrams = () => {
  document.querySelectorAll('[data-js-diagram]').forEach(el => {
    // data-js-diagram is the visual style ("unsafe" lets the attack through,
    // "safe" blocks it). data-js-diagram-id selects the copy and the button,
    // and defaults to the style.
    const name = el.getAttribute('data-js-diagram-id') || el.getAttribute('data-js-diagram')
    const header = el.querySelector('[data-js-diagram-header]')
    const button = document.querySelector(`[data-js-diagram-toggle-for="${ name }"]`)

    if (!button)
      return

    const copy = {
      unsafe: {
        header: {
          happy: 'Normal request',
          sad: 'Hijacked'
        },
        button: {
          happy: 'Hijack the request',
          sad: 'Undo BGP hijack'
        }
      },
      safe: {
        header: {
          happy: 'from origin hijacks',
          sad: 'from origin hijacks'
        },
        button: {
          happy: 'Attempt to hijack',
          sad: 'Undo hijack attempt'
        }
      },
      'forged-unsafe': {
        header: {
          happy: 'Normal request',
          sad: 'Forged path'
        },
        button: {
          happy: 'Forge the path',
          sad: 'Undo forged path'
        }
      },
      'forged-safe': {
        header: {
          happy: 'from most forged paths',
          sad: 'from most forged paths'
        },
        button: {
          happy: 'Attempt to forge the path',
          sad: 'Undo forging attempt'
        }
      }
    }

    button.addEventListener('click', () => {
      if (el.getAttribute('path') === 'happy') {
        el.setAttribute('path', 'sad')
        button.className = 'Button Button-is-bordered Button-has-depth'
      } else {
        el.setAttribute('path', 'happy')
        button.className = 'Button Button-is-primary Button-is-elevated'
      }

      const path = el.getAttribute('path')
      header.textContent = copy[name].header[path]
      button.textContent = copy[name].button[path]
    })
  })
}

const openPossibleTargetFAQItem = () => {
  const target = document.querySelector(':target')
  if (!target || target.tagName.toLowerCase() !== 'details') return

  target.setAttribute('open', '')
  target.scrollIntoView()
}

const init = () => {
  setupShowAllUpdatesToggle()
  setupShowAllRowsToggle()
  setupASNColumnToggle()
  initTesting()
  initDiagrams()

  requestAnimationFrame(() => {
    openPossibleTargetFAQItem()
  })
}

init()
