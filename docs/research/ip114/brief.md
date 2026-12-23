# IP114 clone brief

- Source: `https://www.ip114.eu.org/`
- Local route: `/`
- Owner: `src/app/page.tsx`, `src/app/api/check/route.ts`, `src/app/api/regional-ping/route.ts`, `src/components/sites/ip114/ip114-dashboard.tsx`, and `src/components/sites/ip114/ip114.css`
- Source logo: `https://www.ip114.eu.org/logo.png` → `public/sites/ip114/logo.png`

## Page and responsive layout

The root page is a single Simplified Chinese IP utility dashboard. It uses a dark navy canvas with blue and violet radial glows, translucent rounded cards, beveled inset color bars, muted blue-gray text, and blue-to-purple primary buttons. The content is centered at 960 px. At viewports of at least 1320 px, fixed 228 px information and toolbox sidebars flank the content; narrower layouts hide them. The desktop IP result is a 300 px score card beside a 608 px detail card; six source checks use a three-column grid, two columns below 901 px, and one column below 601 px. Result and tool columns stack below 721 px. A fixed circular theme toggle sits at the upper-right.

Page order: brand header; centered IP lookup with sample shortcuts; score and ownership details; six-source IP comparison; mainland probe Ping map; batch query; persistent history; WebRTC and CIDR tools; dual-stack, DNS leak, speed, connectivity, Ping, and DNS record tools; disclaimer footer.

Matched source measurements: at 1440×960 the Ping card starts at y=1866 (728 px tall), batch at y=2611, history at y=2901, and the first tool row at y=3070. At 390×844 the header starts at y=28, hero at y=129, search at y=267, results at y=394, six-source section at y=1894, Ping at y=3174, batch at y=3748, history at y=4039, and the first tool row at y=4207. The mobile page has no horizontal overflow.

## Interaction map

- IP query accepts an IP or hostname and shows the source's score, reasons, provider/ASN, location, DNSBL, Tor, PTR, and registration verdict data. A blank query resolves the visitor's public IP before checking it. Sample IPs, history entries, batch queries (up to 10), and the main form use the same lookup service.
- Six independent IP sources load on page start; each source can be refreshed separately and compared against the main query. Source links stay external.
- The mainland probe Ping map creates a source-site test job for the current IP, polls its status, and plots returned city latency/loss results. A local Route Handler forwards only validated IPs and task IDs to the fixed upstream endpoint.
- History is saved in local storage and can be reopened or cleared. Theme selection is also persisted.
- WebRTC gathers ICE candidates after explicit user action. Subnet calculator accepts IPv4 and IPv6 CIDR.
- Dual-stack checks IPv4 and IPv6 exits. DNS leak testing and speed tests run only after the visitor starts them; speed test transfers 25 MB down and 5 MB up, matching the source's approximate 30 MB warning.
- Connectivity and Ping measure browser HTTPS request latency, not ICMP. DNS records use Cloudflare DNS-over-HTTPS for A, AAAA, MX, TXT, and NS.

## Data sources and limitations

- IP information and scoring use the source site's public `/api/check` endpoint through a local Route Handler. The proxy accepts only an IP address or hostname and never forwards arbitrary URLs.
- Public-IP source cards use their named public endpoints and enrich results with the same source check API.
- DNS lookups use `cloudflare-dns.com/dns-query`; DNS leak testing uses the public `bash.ws` test service.
- Browser policy, network reachability, and third-party rate limits can affect cross-origin tests. The UI displays unavailable/error states rather than fabricated results.
- Regional probe availability depends on the source site's public API; the local map is an editable geographic schematic with city-level markers rather than the source's province choropleth.
