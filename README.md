# Node Workspace Builder README
<p>
  <a href="https://marketplace.visualstudio.com/items?itemName=EmilyWang.node-workspace-builder">
    <img src="https://img.shields.io/visual-studio-marketplace/v/EmilyWang.node-workspace-builder.svg?style=flat-square">
  </a>
  <a href="https://marketplace.visualstudio.com/items?itemName=EmilyWang.node-workspace-builder">
    <img src="https://img.shields.io/visual-studio-marketplace/i/EmilyWang.node-workspace-builder.svg?style=flat-square">
  </a>
  <a href="https://marketplace.visualstudio.com/items?itemName=EmilyWang.node-workspace-builder">
    <img src="https://img.shields.io/visual-studio-marketplace/r/EmilyWang.node-workspace-builder.svg?style=flat-square">
  </a>
</p>

Work by '996', sick in ICU. Keep your work-life balance, be a developer with happiness!
<p>
  <a href="https://996.icu">
    <img src="https://img.shields.io/badge/link-996.icu-red.svg" alt="996.icu" />
  </a>
  <a href="https://github.com/996icu/996.ICU/blob/master/LICENSE">
    <img src="https://img.shields.io/badge/license-Anti%20996-blue.svg" alt="996.icu" />
  </a>
</p>

Build local dependencies and sync their compiled outputs to the projects that use them. Open the consuming project and its modules in one VS Code workspace. They can live in different workspace folders.

If you think this extension is useful and would like to buy me a juice:
<p>
  <a href="https://paypal.me/emily36107">
    <img src="https://img.shields.io/badge/donate-paypal-brightgreen.svg">
  </a>
</p>

## Requirements

Use VS Code 1.74 or later with a trusted filesystem workspace. Install Node.js and npm on the extension host. Installation and build scripts run with your user permissions.

## Build a project

1. In a local module, set `name` and `version` in `package.json`. List the files or directories to copy in `files`, for example `["dist"]`. Use literal relative paths. The extension includes `package.json` automatically. It does not expand globs.
2. In the consuming project, declare the module under `dependencies` with a compatible semver range.
3. Right-click that project's folder or `package.json` and choose **Watch this project**. This creates `.nodewebproject` and starts a build. Existing `.nodedwswatcher` markers also work.

The builder scans workspace folders, orders dependent modules, and builds shared modules once per run. It checks installed dependencies and dev dependencies, runs host npm with `install --no-save` when needed, and syncs local dependencies before running the consuming module's `npm run build`. Modules without a build script can supply ready-made files. A watched application receives the results in `node_modules`. Its own build script runs only if another selected project consumes it as a module.

Circular dependencies and ambiguous local matches stop planning. A failed step stops the run. The next queued build can proceed. If npm links a dependency directly to its workspace source, the extension leaves the link intact.

**Clean** removes only unchanged copies tracked in the destination module's `.node-workspace-builder.json` for the current dependency graph. It leaves source outputs, lockfiles, unrelated packages and locally edited copies in place. It does not restore previous versions of overwritten files.

## Development

Use Node.js 22 or later for development. Run `npm install`, then `npm test`. Tests in `test/` use temporary workspaces, real local npm commands and a VS Code API stub. Press F5 to start an Extension Development Host.

## Extension Settings

This extension contributes the following settings:

| Settings                                            | Description                                                                                           |
|-----------------------------------------------------|-------------------------------------------------------------------------------------------------------|
| `node-workspace-builder.autoBuildOnStartUp`         | Specify if build the whole workspace on start up.                                                     |
| `node-workspace-builder.autoBuildOnSave`            | Specify if build the whole workspace on saving text documents.                                        |
| `node-workspace-builder.autoBuildOnFoldersChanged`  | Specify if build the whole workspace on workspace folders changed.                                    |
| `node-workspace-builder.buildModulesWithoutInstall` | For whose modules does not need install dependencies before building, specifying this to `true`, you can run build scripts directly.|
| `node-workspace-builder.includedPatterns`           | Specify modules to build using regExp patterns. If leave it as an empty array, this extension will build all modules in workspace.|
| `node-workspace-builder.showOutput`                 | Specify if show logs in output pannel.                                                                |
| `node-workspace-builder.npmPath`                    | Use npm on PATH by default, or set a machine-specific executable, directory or installation prefix.                                                                |

## Keyboard Shortcuts

This extension contributes the following keyboard shortcuts:

| Settings                | Description                                                                                           |
|-------------------------|-------------------------------------------------------------------------------------------------------|
| `Ctrl` + `Alt` + `B`    | Build all project in the whole workspace.                                                             |
| `Ctrl` + `Alt` + `C`    | Clean all project in the whole workspace.                                                             |
| `Shift` + `Alt` + `W`   | Watch selected projects.                                                                              |
| `Shift` + `Alt` + `B`   | Build selected projects (you must watch them first or projects not watched will not be built).        |
| `Shift` + `Alt` + `C`   | Clean selected projects (you must watch them first or projects not watched will not be built).        |
