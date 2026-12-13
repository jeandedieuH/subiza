# Marketing design system

## Visual direction

The marketing site uses warm paper (`#fffcf5`) and near-black forest (`#152f29`) with sunlight yellow (`#ffcb48`) from the Subiza brand. The tone is editorial, human, and buyer-focused: generous whitespace, fine rules, large readable copy, real product fragments, and restrained use of photography. Dark mode uses deep forest rather than neutral black.

## Typography

- DM Sans variable, Latin, normal, self-hosted at `/fonts/dm-sans-latin.woff2` (SIL OFL 1.1; see `public/fonts/dm-sans-OFL.txt`).
- Newsreader variable, Latin, italic, self-hosted at `/fonts/newsreader-italic-latin.woff2` (SIL OFL 1.1; see `public/fonts/newsreader-OFL.txt`).
- Newsreader italic is reserved for emphasis inside display and section titles. Mono type is reserved for code and compact technical details.

## Layout and motion

Pages share `.wrap` at a maximum width of 1240px with viewport-dependent side gutters. Primary actions are sunny yellow pills with ink text, a 44px medium target, and a 52px large target. Motion is intentionally restrained: a single short eased rise on the homepage hero, slightly delayed artwork, and staggered chat messages. Hover and press states provide small physical feedback. Reduced-motion users receive no smooth scrolling or decorative animation.

## Photography and illustration

Portraits are illustrative examples of support work, not customer endorsements, testimonials, or representations of Subiza users.

- `public/images/support.webp` and `support-640w.webp`: Pexels photo 3769021 by Andrea Piacquadio, Pexels License, source `https://www.pexels.com/photo/happy-ethnic-woman-sitting-at-table-with-laptop-3769021/`.
- `public/images/team.webp` and `team-640w.webp`: Pexels photo 9049696 by SHVETS production, Pexels License, source `https://www.pexels.com/photo/two-smiling-women-using-a-laptop-9049696/`.
- `public/images/workspace.webp` and `workspace-640w.webp`: Pexels photo 20447536 by Ahmed, Pexels License, source `https://www.pexels.com/photo/photo-of-a-woman-wearing-eyglasses-sitting-with-a-laptop-by-a-window-20447536/`.
- Avatar examples use Unsplash photos `photo-1494790108377-be9c29b29330` (Elena), `photo-1500648767791-00dcc994a43e` (David), and `photo-1531123897727-8f129e1688ce` (Nia), under the Unsplash License.

## Integration marks

The channel strip uses authentic static SVG marks stored locally in `public/images/integrations/`, fetched from the gilbarbara/logos CDN collection:

- WhatsApp: `https://cdn.jsdelivr.net/gh/gilbarbara/logos@main/logos/whatsapp-icon.svg`
- Slack: `https://cdn.jsdelivr.net/gh/gilbarbara/logos@main/logos/slack-icon.svg`
- Discord: `https://cdn.jsdelivr.net/gh/gilbarbara/logos@main/logos/discord-icon.svg`
- Gmail: `https://cdn.jsdelivr.net/gh/gilbarbara/logos@main/logos/google-gmail.svg`

Live chat uses the Lucide `MessagesSquare` mark in Subiza gold. These marks identify compatible or planned channels and do not imply endorsement by their owners.
