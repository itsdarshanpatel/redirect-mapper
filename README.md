# Speedwright Redirect Mapper

Free browser tool that matches the URLs of an old website to a new one and writes the 301 redirects.

**Use it:** https://itsdarshanpatel.github.io/redirect-mapper/

- Paste or upload sitemap XML, CSV or one-URL-per-line lists
- Matching by exact path, same slug, then similar words (with a confidence score)
- Exports `.htaccess` (Apache/LiteSpeed), Nginx, Netlify/Cloudflare `_redirects` and CSV
- Warns about redirect chains and loops
- Runs 100% in your browser, nothing is uploaded

## Tests

```
node test.js
```

MIT licence. By [Darshan Patel](https://itsdarshanpatel.com), WordPress developer.
