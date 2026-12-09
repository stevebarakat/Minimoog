# AI Control (MCP)

An AI assistant can play and shape the synth through a local MCP server.
It is off by default and works only with the dev server on your own computer.

## Use

1. `npm install` (Node 22.18 or newer)
2. `npm run dev`
3. Add the server to your AI app, for example with Claude Code:

   ```bash
   claude mcp add minimoog -- node /full/path/to/Minimoog/mcp/server.ts
   ```

4. Open `http://localhost:5173/?ai` and click the page once to start audio.

## Tools

| Tool              | What it does                       |
| ----------------- | ---------------------------------- |
| `get_synth_state` | Read all knobs and switches        |
| `set_params`      | Set knobs, with range checks       |
| `list_presets`    | List the built-in presets          |
| `load_preset`     | Load a preset by id                |
| `play_notes`      | Play a short monophonic sequence   |
| `stop_all_notes`  | Silence everything                 |

## Safety

- The page connects only when the URL has `?ai`, and only in a dev build.
- The server listens on `127.0.0.1` only and accepts only localhost pages.
- Any program on your computer can reach that port while the server runs.
- Another port: set `MINIMOOG_AI_PORT` and open `/?ai=PORT`.
