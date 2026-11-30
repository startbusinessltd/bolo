# Bolo redesign brief (for implementation agents)

The client approved a design: 40 screens, built as HTML prototypes in
`C:\Users\ankit\Documents\AI-Language Learning app\Bolo-Client-Review\prototype\NN-Name.dc.html`.
The same screens are rendered as PNGs in `...\Bolo-Client-Review\screens\light\` and `...\screens\dark\`.
Your job is to make the React screens match those designs in **layout, structure, hierarchy, components and content arrangement**, not just colours.

## Read first
1. Read the `.dc.html` file for each of your screens.
   - The markup is plain HTML with inline styles.
   - `<sc-for>`/`<sc-if>` are loops and conditionals.
   - The `class Component` script at the bottom holds the sample data and interactions.
2. Look at the matching PNG in `screens\light\` with the Read tool to see it.
3. Read the current React screen to learn its logic, store, API, voice and routes.

## Rules
- **Keep every behaviour.**
  - Preserve every API call, store read/write, effect, voice/mic/STT/TTS call, timer, route, handler, aria attribute, and error/offline/empty/loading state.
  - You are changing JSX structure and styling.
  - If the design shows a feature the app has no data or logic for, do not invent fake numbers or data. Leave it out, or show it only with real data the screen already has.
  - Sample names and numbers in the prototype are placeholders.
- **Colours:** the app now uses a blue "Sky" theme, not the purple of the prototype.
  - Use only theme tokens, never the prototype's hex values.
  - Tailwind colours: `bg surface surface2 ink muted dim`.
  - `cyan` is the main blue accent and `violet` is the light accent.
  - `mint`, `amber` (mango) and `rose` are also available, all with `/alpha`.
  - Where the prototype uses #6C4DFF/#7B61FF, use `cyan` / `grad-btn`. Where it uses #FFB84D, use `amber`. Where it uses #34E0A1, use `mint`. Where it uses #FF6B7A, use `rose`.
- **Card style** (matching the reference image: airy, white glass cards, soft shadow, big radius):
  - Use the `.glass` class (surface, hairline and soft shadow) with `rounded-xl3` (28px) or `rounded-[24px]`.
  - Use generous padding.
  - Icon tiles are soft tinted circles or squircles, e.g. `bg-cyan/10 text-cyan`, `bg-mint/15 text-mint`, `bg-amber/15 text-amber`, `bg-rose/10 text-rose`.
- **Buttons:**
  - The primary button is `<Button>` from `@/components/ui`: solid blue with a 3D lip.
  - The playful 3D colour buttons are `.btn-mint`, `.btn-mango` and `.btn-coral`.
  - On a blue hero card, a white pill button with blue text is good: `bg-white text-cyan`.
- **Hero cards** may be solid `grad-btn` blue blocks with white text, like the reference "At a restaurant?" card. Photos keep a dark fade where text sits on top of them.
- **Kit:**
  - `@/components/ui` provides Screen (the `nav` prop shows the floating bottom nav), Button, Chip, Card, Pill, Bar, Ring, Toggle, Segmented, Sheet, Wave, Title, PhotoCard, IconBadge and others.
  - `@/components/Orb` provides Orb and MiniOrb.
  - `@/components/Flag` provides Flag.
  - Do NOT edit `src/components/*`, `src/index.css`, `tailwind.config.js` or `src/lib/*`.
- **Icons:** use lucide-react, not emoji.
- **Fonts:** `font-display` (Plus Jakarta Sans) for headings, extrabold for big numbers.
- **Theme and touch:** both light (default) and dark must work. That follows automatically if you use tokens. Keep tap targets at least 44px.
- **Commands:** do not run git, `npm run build` or a dev server. Run `npx tsc --noEmit` and fix any errors in your own files; ignore errors from files you don't own.
- **Ownership:** edit ONLY the files assigned to you. If a `parts/*` file is imported by screens outside your group (check with grep), you may restyle it, but keep its exports and props unchanged.

## Report
At the end, report: the files changed, what now matches the design, anything in the design you skipped and why, and the tsc result.
