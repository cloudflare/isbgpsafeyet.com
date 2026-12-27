import { getAssetFromKV } from '@cloudflare/kv-asset-handler'
import OPERATORS_STRING from '../data/operators.csv'
import ISP_TWITTER_STRING from '../data/twitter.csv'

import pickBy from 'lodash.pickby'

/**
 * Simple CSV parser that returns an array of objects with column headers as keys.
 * Does not use Node.js Buffer, compatible with Cloudflare Workers.
 */
function parseCSV(csvString) {
  const lines = csvString.trim().split('\n')
  if (lines.length === 0) return []
  
  const headers = lines[0].split(',').map(h => h.trim())
  const rows = []
  
  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',')
    const row = {}
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = (values[j] || '').trim()
    }
    rows.push(row)
  }
  
  return rows
}

/**
 * The DEBUG flag will do two things that help during development:
 * 1. we will skip caching on the edge, which makes it easier to
 *    debug.
 * 2. we will return an error message on exception in your Response rather
 *    than the default 404.html page.
 */
const DEBUG = false

const IS_BGP_SAFE_YET = false // TODO - update when safe ;)

// The page reads this to decide whether the ?mock= test override is allowed.
// ENVIRONMENT comes from wrangler.toml. If it is missing, the page behaves as
// production.
const PAGE_ENVIRONMENT = typeof ENVIRONMENT === 'string' ? ENVIRONMENT : 'production'

const OPERATORS = parseCSV(OPERATORS_STRING)
const ISP_TWITTER = parseCSV(ISP_TWITTER_STRING)

function statusSortIndex(status) {
  return [, 'safe', 'partially safe', 'unsafe'].indexOf(status)
}

// Yay for stable sorting in ES2019!
OPERATORS.sort(function(a, b) {
  return +a.rank - +b.rank
})

OPERATORS.sort(function(a, b) {
  return statusSortIndex(a.status) - statusSortIndex(b.status)
})

const majorCloudASNs = [
  '13335', // Cloudflare
  '14907', // Wikimedia
  '15169', // Google
  '16509', // Amazon
  '12876', // Scaleway
  '9009', // M247
  '2906', // Netflix
  '14061', // DigitalOcean
  '8075', // Microsoft
]

let MAJOR_OPERATORS_COUNT = 0

for (let i = 0; i < OPERATORS.length; i += 1) {
  const operator = OPERATORS[i]
  const rank = +operator.rank

  const major = (1 <= rank && rank <= 24) || majorCloudASNs.includes(operator.asn)
  if (major) MAJOR_OPERATORS_COUNT += 1

  operator.major = major
}

addEventListener('fetch', event => {
  try {
    event.respondWith(handleEvent(event))
  } catch (e) {
    if (DEBUG) {
      return event.respondWith(
        new Response(e.message || e.toString(), {
          status: 500,
        }),
      )
    }
    event.respondWith(new Response('Internal Error', { status: 500 }))
  }
})

async function handleEvent(event) {
  const url = new URL(event.request.url)
  let options = {}

  try {
    if (DEBUG) {
      options.cacheControl = {
        bypassCache: true,
      }
    }

    const page = await getAssetFromKV(event, options)

    // Allow headers to be altered
    const response = new Response(page.body, page)

    // Manually adding utf8 charset for now until https://git.io/Jf1aQ is added to release
    const contentType = response.headers.get('content-type')
    if (contentType.startsWith('text')) {
      response.headers.set('content-type', contentType + '; charset=utf8')
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      response.headers.set('Cache-Control', 'public; max-age=60')
      response.headers.set('Content-Security-Policy', "default-src 'none'; script-src 'self' data: 'unsafe-inline'; object-src 'none'; style-src 'self' ui.components.workers.dev; img-src 'self'; media-src 'none'; frame-src 'none'; font-src 'none'; connect-src 'self' invalid.rpki.isbgpsafeyet.com valid.rpki.isbgpsafeyet.com aspa-invalid.rpki.cloudflare.com")
      response.headers.set('X-XSS-Protection', '1; mode=block')
      response.headers.set('X-Frame-Options', 'DENY')
      response.headers.set('Referrer-Policy', 'unsafe-url')

      return new HTMLRewriter()
        .on('head', new VarInjector('ISP_TWITTER', ISP_TWITTER))
        .on('head', new VarInjector('ENVIRONMENT', PAGE_ENVIRONMENT))
        .on('[data-is-bgp-safe-yet]', new StringInjector(IS_BGP_SAFE_YET ? 'Yes.' : 'No.'))
        .on('[data-major-operators-count]', new StringInjector(MAJOR_OPERATORS_COUNT))
        .on('table[data-js-table]', new OperatorsTableBuilder(OPERATORS))
        .transform(response)
    } else {
      response.headers.set('Cache-Control', 'public; max-age=86400')

      return response
    }
  } catch (e) {
    // if an error is thrown try to serve the asset at 404.html
    if (!DEBUG) {
      try {
        let notFoundResponse = await getAssetFromKV(event, {
          mapRequestToAsset: req => new Request(`${new URL(req.url).origin}/404.html`, req),
        })

        return new Response(notFoundResponse.body, { ...notFoundResponse, status: 404, headers: {'Content-Type': 'text/html'}})
      } catch (e) {}
    }

    return new Response(e.message || e.toString(), { status: 500 })
  }
}

class VarInjector {
  constructor(name, body) {
    this.name = name
    this.body = body
  }

  element(element) {
    element.prepend(`
    <script>
      const ${ this.name } = ${ JSON.stringify(this.body) };
    </script>
    `, {
      html: true
    })
  }
}

class StringInjector {
  constructor(string) {
    this.string = string
  }

  element(element) {
    element.setInnerContent(this.string)
  }
}

const safeAttr = (str) => {
  return str.replace(/"/g, '&quot;')
}

function template(rows) {
  const columns = ['name', 'type', 'details', 'status', 'asn']

  function each(value, func) {
    let out = ''
    for (let key in value) {
      out += func(value[key], key)
    }
    return out
  }

  function tbody(v) {
    return `
      <tbody>
        ${ each(v, row) }
      </tbody>
    `
  }

  function row(r) {
    const major = r.major
    r = pickBy(r, (v, k) => columns.indexOf(k) !== -1)

    return `
      <tr data-status="${ r.status.replace(/ /g, '-') }" data-is-major="${ major }">
        ${ each(r, cell) }
      </tr>
    `
  }

  function cell(val, key) {
    return `
      <td data-column="${ key }" data-value="${ safeAttr(sortKey(key, val).toString()) }"><span title="${ safeAttr(val) }">${ val }</span></td>
    `
  }

  function sortKey(key, val) {
    if (key === 'status')
      return statusSortIndex(val)
    else
      return val
  }

  return tbody(rows)
}

class OperatorsTableBuilder {
  constructor(operators) {
    this.operators = operators
  }

  element(element) {
    element.append(template(this.operators), {
      html: true
    })
  }
}
