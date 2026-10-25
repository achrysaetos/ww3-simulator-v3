# Commands and zoom

The map draws forces at three levels of detail, so the whole of East Asia reads as a strategic map and the strait reads as formations.

- **Whole commands, below scale 45.** A nation's forces on its own ground draw one mark per real command and arm, at the command's headquarters. China has its five theatre commands (Eastern at Nanjing, Southern at Guangzhou, Western at Chengdu, Northern at Shenyang, Central at Beijing). Japan has its five regional armies (Northern, Northeastern, Eastern, Middle, Western). South Korea has the Ground Operations Command and the Second Operations Command. Taiwan has the 6th, 10th and 8th Army Corps, the Hualien-Taitung Command and the Kinmen, Matsu and Penghu Defense Commands. United States forces on Japanese and Korean ground are US Forces Japan and US Forces Korea. North Korea is the Korean People's Army and Russia the Eastern Military District. A district joins the command its province belongs to, or failing that the command with the nearest headquarters (`src/ui/commands.ts`). The army's token carries the command's size mark (XXXX a theatre, XXX an army or corps). Its fleet and air wing sit small on either side, and its name sits beside it, right, left or below, or not at all when all three are taken. Forces at sea, on another nation's ground and on the move stay formations.
- **Garrisons behind the lines, below scale 100.** A nation keeps its forces in districts behind the lines in one mark per command and arm, at their force-weighted centre. A district is behind the lines when it touches neither the sea nor another nation's home ground, and every neighbour has the same holder, so no front touches it. Forces on coasts, borders and fronts show as formations, merged within 90 px.
- **Formations, from scale 100.** The strait view and closer draw formations: those of one parent within 170 px share a token, the rest of one owner and arm within 90 px; from scale 240 each has its own (see [Formations](./formations.md)).

Below scale 100, columns on the move of one owner and arm within 90 px of each other share one mark, drawn at the biggest column with its trail. A drag of a whole command therefore draws a few columns instead of one per district.

## Sub-features

- `commands-marks`: at the East Asia view China draws at most 15 marks at home (five commands by three arms), each named for its theatre.
- `commands-panel`: pressing a command's mark opens the formation panel with the command's name in place of `around <district>`, its total strength and district count, and the hint `Zoom in to see its formations.` A garrison mark between the views reads `<command>, behind the lines`.
- `commands-drag`: dragging a command's mark sends its forces from every district it covers, as for any badge that covers several districts (see `drag-group` in [Drag orders](./drag-order.md)). Keys `1` to `9` send a share.
- `commands-split`: zooming in splits the command into garrisons behind the lines and coastal and border formations, then into all formations at the strait view.

## How to get to it (user POV)

Zoom out with the wheel to see the whole of East Asia. Press a command's mark to read it, or drag it to order the whole command. Zoom in to split it.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/commands.cjs`. At the East Asia view (scale 28) it asserts China draws at most 15 marks at home, each named for a theatre, with an army mark for every one of the five, and that US Forces Japan shows. It presses the Eastern Theatre's army and checks the panel names it, then drags it onto Fuzhou and checks that orders went out from more than one district. At scale 60 it asserts a Chinese garrison mark exists, and at the strait view (136) that no mark is a command.

On 2026-10-25 it showed 45 marks at the East Asia view (China 13), where the formations had drawn 74 (China 45). The drag sent 40 orders.

## Gotchas

- A command's mark sits at its headquarters, not over its forces. Use `badges()` positions, never the headquarters, to press it.
- `badges()` sets `command` to the command's name for a whole command and for a garrison mark, and to `''` for a formation.
- Command names hide where they would cover a badge, a city or a louder name. A missing name is crowding, not a missing command.
