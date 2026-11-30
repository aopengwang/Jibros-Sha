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

Ids are the content ids from `/api/content` (and `server/content/*.py`).
`docs/art-prompts.md` has a consistent style and a subject for every card (for an image
generator or an artist). The gallery (`/?gallery`, "Card art") shows which cards have
images.
