# GM panel test harness

Runtime checks for the GM panel (`src/ui/gm/gmpanel.js`) without logging into the game: loads the
real panel module against a stub game object and asserts the whole flow — password gate, wrong
password, unlock, tabs, command rows, debug/warp/log rendering, command sends, log recording.
Errors thrown inside DOM event handlers are captured too (`window.__errs`), which is how silent
panel crashes get caught.

## Run

From the client's folder:

    # 1. bundle the panel + this entry into a self-contained script
    ./node_modules/.bin/esbuild gmtest/entry.js --bundle --format=iife --outfile=gmtest/gmtest.js

    # 2. serve this folder with any static server
    python3 -m http.server 3099 --directory gmtest

    # 3. open http://<host>:3099/gmtest.html — results render on the page.
    #    For automated runs: window.__done (bool) and window.__results (array of {name,status,info}).

All steps must pass with zero window errors before a panel change is deployed.