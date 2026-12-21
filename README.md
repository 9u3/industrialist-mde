# Industrialist MDE & Valve Planner

A fan-made static web page for the Roblox game *Industrialist*. It is not affiliated with the game's developers.

- **MDE optimizer** ranks every Modular Diesel Engine build (1-400 cylinders, throttle 0-100%, Air:Fuel 10-16)
  on each diesel by a weighted score: power^w / (fuel^w x parts^w x pollution^w).
  - Builds that nothing beats on every stat at once are marked P.
  - Fleet modes rank n copies of a build: reaching a power target, or burning a fuel supply.
  - The #1 build shows its parts, its cost and the Valve Controls that feed its fleet.
  - Results download as CSV.
- **Valve splitter** finds the Valve Controls that split one pipe into equal or listed flows.
  - Both layouts use outputs - 1 valves.
  - **Manifold** (the default): the valves sit in a row, and each bypass feeds one output. For equal outputs
    the settings run 100/n, 100/(n-1), ... 25, 33.3333, 50.
  - **Tree**: splits in halves where it can, with as many whole-percent settings as possible, then the fewest
    levels.
  - It flags any flow above a Valve Control's 120 L/s, which needs a Large Fluid Valve Control.

Every setting is kept in the page link: **Copy link** shares exactly what you ran.

All the work happens in the browser. The page has no server and no build step, and it loads nothing from
other sites.

## Run it locally

Module scripts and the Web Worker do not load from `file://`, so serve the folder:

    py -m http.server 8000

Then open http://localhost:8000.

## Publish on GitHub Pages

1. Create an empty repository on GitHub.
2. Push this folder to it. In this folder, run:

       git init -b main
       git add .
       git commit -m "Industrialist MDE & Valve Planner"
       git remote add origin https://github.com/<you>/<repo>.git
       git push -u origin main

3. On GitHub, open the repository's Settings, then Pages. Under "Build and deployment", set Source to "Deploy
   from a branch", choose `main` and `/ (root)`, and save.
4. The site appears at `https://<you>.github.io/<repo>/` after a minute or two.

## Files

| File | What it does |
|---|---|
| `index.html`, `css/style.css` | The page. |
| `js/app.js` | Forms, links and results. |
| `js/worker.js` | Builds and ranks the engine tables off the page's thread. |
| `js/mde.js` | The Modular Diesel Engine model. |
| `js/optimize.js` | Filters, fleet modes, scoring and ranking. |
| `js/pareto.js` | Pareto-optimal check. |
| `js/valves.js` | Valve Control split planner. |
| `LICENSE` | GNU General Public License v3.0. |

## License

This project is licensed under the GNU General Public License v3.0; see [LICENSE](LICENSE).

`js/mde.js` is a port of MIT-licensed code (see below). Its MIT notice stays with it, and the MIT terms allow
it to be part of a GPL-3.0 project.

## Credits and accuracy

- **MDE model:** ported from the
  [Industrialist Production Calculator](https://github.com/Pollywrath/Industrialist-Production-Calculator) by
  Pollywrath, under the MIT License. The notice is kept in `js/mde.js`.
- **Differences from that calculator:**
  - Flywheels are left out (the wiki calls them cosmetic).
  - Each build always uses its best generator count.
- **Part costs:** taken from the Industrialist wiki.
- **Accuracy:** the model matches the wiki's documented builds. Check a build in game before you commit to it.
