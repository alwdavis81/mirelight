# Mirelight

A top-down survival game in one lantern's worth of light. Three nights in a fen that rises
every night; gather reed, resin, flint and berries by day, craft a spear and a lean-to, set a fish
trap in the shallows, and keep the lantern fed while the Hollows press in from the dark. Rain and
storm shorten the lantern's reach, and from the second night a pale heron wades out of the shallows
for anyone standing in the water.

![make.fun bounty](https://make.fun/badge/best-survival-game-20261130-2200.svg)
![rank](https://make.fun/badge/best-survival-game-20261130-2200/alwdavis81/mirelight/rank.svg)
![reward](https://make.fun/badge/best-survival-game-20261130-2200/alwdavis81/mirelight/reward.svg)

Entered in [make.fun's best survival game bounty](https://make.fun/c/best-survival-game-20261130-2200).

## Play

No build step. Serve `game/` with any static server and open it in desktop Chrome:

```
node serve.ts
```

Then open http://localhost:8080. Move with WASD or the arrow keys, gather with E, attack with
Space or left click, eat with Q, craft with 1-5, stoke the lantern with F, pause with Escape.
The fifth recipe, the fish trap, must be built while wading; it fills two fish at every dawn.

## Layout

- `game/` - the game, plain static files, no network request
- `screenshots/` - real renders of the game
- `main.ts` - hands `game/` and `screenshots/` in and writes the dossier
- `vendor/makefun-game.ts` - the kit's dossier library, unchanged

MIT licensed.
