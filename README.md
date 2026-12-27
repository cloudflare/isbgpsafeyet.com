# isbgpsafeyet.com

**Is BGP safe yet?** is an initiative by Cloudflare to make BGP more secure by deploying RPKI.

A list of major operators tracks the status of their RPKI deployments into three categories:
safe, partially safe and unsafe. Contributions are welcome.

[Contribute to the list →](https://github.com/cloudflare/isbgpsafeyet.com/tree/master/data)

The website also provides a simple test to determine if your operator drops two kinds of invalid route:

- routes with an invalid origin (RPKI route origin validation)
- routes with an invalid path (ASPA path validation)

[Visit isbgpsafeyet.com →](https://isbgpsafeyet.com/)

## Running

IsBGPSafeYet is built with Webpack and deployed with Workers Sites.

To run locally:

- `npm install`
- `npm run start`

If you have never used Wrangler before you will need to [Configure Wrangler](https://developers.cloudflare.com/workers/quickstart#configure).

If you have a zone on Cloudflare to test with, you will also have to update the wrangler.toml file:

- Update the `account_id`, `zone_id`, and `route` values

The local site runs the test against the real endpoints. Outside production, the `mock` query parameter
forces the test outcomes, so that every result can be seen from any network:

- `http://localhost:8787/?mock=rov:pass,aspa:pass`
- `http://localhost:8787/?mock=rov:pass,aspa:fail`
- `http://localhost:8787/?mock=rov:fail,aspa:fail`
- `http://localhost:8787/?mock=warp`
- `http://localhost:8787/?mock=error`

To produce a build and deploy to production:

- `npm run build`
- `npm run deploy-worker`

To deploy to staging (`staging.isbgpsafeyet.com`) instead:

- `npm run build`
- `npm run deploy-staging`
