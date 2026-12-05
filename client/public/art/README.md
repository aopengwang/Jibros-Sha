# Art slots

Drop images here and they replace the built-in ink illustrations. Refresh the page; no
rebuild or restart needed:

- `cards/<card id>.png|webp|jpg`: card art, e.g. `cards/strike.webp`. Landscape 10:7
  (e.g. 1000×700), cropped from the centre.
- `heroes/<hero id>.png|webp|jpg`: hero portraits, e.g. `heroes/guan_yu.png`.
- `heroes/<hero id>@<variant>.png|webp|jpg`: an alternate portrait a skill switches the hero
  card to during a game. Until the file exists, the hero keeps the usual portrait.
  - `heroes/donald@dodged_a_bullet.png`: Donald after Dodged a Bullet.
  - (New ones: in the skill, call `game.set_portrait(owner.seat, "<variant>")`, then add the
    file here as `<hero id>@<variant>.png`.)

- `fx/<name>.png|webp|jpg`: an image an animation uses instead of its built-in drawing.
  - `fx/whale.png`: the whale in Mr. Liang's DeepSeek, which leaps up and dives into the draw
    pile. Facing **right** (it's tipped nose-down as it dives), on a transparent background,
    about 3:2 (e.g. 480x320); it's shown about 96x64 on the table.
  - `fx/probabilistic_model.png`: Sam Altman's Probabilistic Model picture, shown on top of the
    draw pile, held still for a moment, then spun fast and slowing to a stop (about 2 s).
    Square (e.g. 256x256), on a transparent background; it's shown 96x96 on the table.

Ids are the content ids from `/api/content` (and `server/content/*.py`).
`docs/art-prompts.md` has a consistent style and a subject for every card (for an image
generator or an artist). The gallery (`/?gallery`, "Card art") shows which cards have
images.
