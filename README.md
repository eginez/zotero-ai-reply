# Zotero AI Reply

A minimal Zotero 7 plugin that answers commented PDF annotations using a single OpenAI-compatible endpoint.

## What it does

- Works on one selected paper at a time
- Reads only PDF annotations that have a comment/question
- Uses one request per paper
- Uses the whole paper text as context when it fits the configured estimate
- Falls back to the beginning of the paper text when it does not fit
- Writes answers back into each PDF annotation comment inline

## Endpoint assumptions

The plugin expects an OpenAI-compatible chat endpoint, for example:

- LiteLLM
- vLLM
- OpenAI-compatible gateways

The configured endpoint should usually be the API base URL, such as:

- `http://localhost:4000/v1`
- `http://localhost:8000/v1`

The plugin sends requests to:

- `{baseURL}/chat/completions`

If you enter a URL that already ends with `/chat/completions`, it uses it as-is.

## Configuration

Open Zotero preferences and find the plugin pane.

Configure:

- `Endpoint URL`
- `Model`
- `API Key` optional
- `Extra Headers JSON` optional
- `Max Output Tokens`
- `Temperature`
- `Timeout (ms)`
- `Estimated Context Tokens`

Example extra headers:

```json
{
  "X-Provider": "copilot",
  "X-Project": "research"
}
```

## Usage

1. Select one paper item or one PDF attachment in Zotero.
2. Run `Answer Annotations` from the Tools menu or the item context menu.
3. The plugin updates the selected PDF annotations in place by appending an `AI Reply:` block to each commented annotation.

## Install from source

Use Zotero's extension proxy mechanism.

1. Close Zotero.
2. Find your Zotero profile directory.
3. In the `extensions` directory, create a file named:

```text
zotero-ai-reply@eginez.xyz
```

4. Put the absolute path to this repository root inside that file.
5. Restart Zotero.

The plugin root is this repository directory, containing:

- `manifest.json`
- `bootstrap.js`

## Notes

- This first version stores the API key in Zotero preferences.
- Repeated runs replace the existing `AI Reply:` block for each annotation instead of duplicating replies.
- The plugin currently handles only selected-paper workflows, not batch collection runs.
