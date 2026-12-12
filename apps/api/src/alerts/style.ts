// The Curbside design system (apps/web/DESIGN.md) for the few pages this server renders itself.
// Values are copied from apps/web/src/design/tokens.css, because these pages load no files.
export const CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;padding:40px 16px;background:#F3EEE6;color:#14233C;font:400 17px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue","Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:600px;margin:0 auto}
main.wide{max-width:760px}
.brand{margin:0 0 16px;font-weight:600;color:#14233C}
.card{margin:0 0 16px;padding:28px 24px;border-radius:28px;background:#FFFBF5;box-shadow:inset 0 1px 0 #fff,0 10px 30px rgba(60,40,20,.08)}
h1{margin:0 0 12px;font-size:28px;font-weight:400;line-height:1.25}
h2{margin:0 0 8px;font-size:20px;font-weight:400;line-height:1.5}
p{margin:0 0 12px;color:#3B4A61}
.card>:last-child{margin-bottom:0}
.meta{color:#536178}
form{margin-top:24px}
button{min-height:56px;padding:12px 28px;border:0;border-radius:999px;background:#14233C;color:#FFFBF5;font:inherit;font-size:18px;font-weight:500;cursor:pointer}
a{display:inline-block;min-height:44px;padding:8px 0;margin-right:20px;color:#14233C}
button:focus-visible,a:focus-visible,iframe:focus-visible{outline:3px solid #14233C;outline-offset:3px}
iframe{display:block;width:100%;height:70vh;border:1px solid rgba(20,35,60,.12);border-radius:16px;background:#F3EEE6}
pre{margin:0;font:inherit;white-space:pre-wrap}
`;
