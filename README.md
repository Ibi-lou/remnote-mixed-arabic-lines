# Mixed Arabic Lines

RemNote picks one direction per document. In an Arabic document every line is right-aligned, Latin lines too, and punctuation jumps to the wrong side. This plugin gives every line its own reading direction, in the editor and in the flashcard queue.

- Bullets and indentation stay on the document side, so the hierarchy stays clear (no zigzag).
- **Soft background (default):** a line in the other language than its document aligns to its own side and gets a soft background, slightly smaller, like a translation line. Headings only get their own side.
- **Clean:** every line reads in its own direction but starts against the bullet.

Switch between the two under Settings, Plugins, Mixed Arabic Lines.

## How it works

The plugin runs sandboxed (no native DOM access), so it also works on mobile once published. It reads the rems of the open document and of the current flashcard, detects the first strong letter of each line (Arabic or Latin), and registers CSS for those lines. Lines it has not scanned yet still read in the right direction through `unicode-bidi: plaintext`.

## Flashcard queue

Each card takes the side of its document title: a card from a Latin-titled document is laid out left to right, a card from an Arabic-titled document right to left. Lines in the other language get the same soft background as in documents.

## Develop

```
npm install
npm run dev   # serves on http://localhost:8081
```

In RemNote: Settings, Plugins, Build, Develop from localhost, `http://localhost:8081`.

## Build

```
npm run build   # creates PluginZip.zip
```

## License

MIT
