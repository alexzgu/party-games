# Party Box

[Play Party Box](https://alexzgu.github.io/party-games/) in a browser or install it on your home screen. Open the app online first and let it finish caching. Local games and saved packs can then work offline. Room setup, Community, AI generation and web verification need a connection.

## Choose a game

| How to play | Games |
| --- | --- |
| One device | Heads Down., Spectrum, Inn Co Hear Ant, Big Board, Don't Say It, Brain Freeze, Odd One Out, Snake |
| One device or a room | Would You Rather, Most Likely To, Picture Reveal |
| Solo or a room | Smarty Pants |
| Party games with player phones | Snark Tank, Word Salad, Doodle Brawl, Sketchy, Bad Hand |
| Card games with player phones | Go Fish, Big 2, Texas Hold'em, Spoons |

Solo also includes Big Board and Snake. For a room, open the host screen and leave it running. Players scan its QR code or enter the room code on their phones. Spectators can watch. The oldest connected human player can lead from their phone. The shared screen confirms a start with disconnected seats.

## Packs and privacy

Use a game's pack list to make, import or export content. JSON preserves the pack format. CSV and Markdown are also available. Community lets players browse shared packs online. Word Salad supports local transfers only. Odd One Out uses Heads Down. packs.

Private blocks Community sharing. Offline import runs locally. Smart Import and other AI features send the relevant input to a provider even for private packs. Settings supports direct Anthropic or OpenAI keys and access through a wizard pass. The Cloudflare Worker keeps its provider credentials and pass phrases on the server. Only explicitly public requests can use the shared OpenAI key. Web verification requires a public pack, an eligible provider and server support when using a pass.

## Develop and verify

Use Node.js 22 and npm. Run `npm ci` and `npm run dev` for the development server. The browser check uses the production build and a temporary local server. Install the Playwright browser once.

```sh
npm run check
npm run worker:check
npm test
npm run build
npm run check:entry
npm run check:chunks
npx playwright-core install --only-shell chromium
npm run check:browser
```

Built-in packs live in `src/content/`. Use `npm run list -- forehead` to inspect a game's content and `npm run test:content` to validate packs. Production code loads each game's packs through `src/lib/packs/`. The combined `src/lib/content.ts` is for tests.

[GitHub Pages deployment](.github/workflows/deploy.yml) checks and publishes the frontend on pushes to main. The owner deploys the [Cloudflare Worker](worker/README.md) separately. The [daily backup](.github/workflows/library-backup.yml) covers the public library. Local history, saved rooms and private packs stay on the device.

See [SPEC.md](SPEC.md) for the games and [AGENTS.md](AGENTS.md) for pack formats and project conventions.
