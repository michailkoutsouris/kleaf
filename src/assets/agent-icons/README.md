# Agent icons

The logos Settings > Agents shows for an agent grant (`src/features/settings/agent-icons.tsx`).
They ship with the app: nothing is fetched at run time.

Source: the npm package `@lobehub/icons-static-svg` 1.107.0 (https://github.com/lobehub/lobe-icons),
MIT licence. Each file is the package's `icons/<name>.svg`, copied unchanged and renamed to the
grant's icon key:

| File | Package file |
| --- | --- |
| claude.svg | claude-color.svg |
| openai.svg | openai.svg |
| gemini.svg | gemini-color.svg |
| copilot.svg | githubcopilot.svg |
| cursor.svg | cursor.svg |
| windsurf.svg | windsurf.svg |
| mistral.svg | mistral-color.svg |
| perplexity.svg | perplexity-color.svg |
| deepseek.svg | deepseek-color.svg |
| grok.svg | grok.svg |
| meta.svg | meta-color.svg |
| ollama.svg | ollama.svg |
| lmstudio.svg | lmstudio.svg |

The one-colour marks (`fill="currentColor"`) are drawn as a CSS mask in the text colour, so they
follow the theme; the coloured ones are plain images. The logos are the trademarks of their owners,
shown only to name the agent a person connects.
