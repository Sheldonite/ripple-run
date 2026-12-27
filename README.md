# Ripple Run

## Play on two phones

Open [Online VS](https://ripple-run.onrender.com/?play=versus&online=1) and tap **Create room**. Your friend can scan the QR code or open the invite, then tap **Join room**. They can also open Online VS and type the five letters.

Both players tap **Ready**. Your board is the larger one in portrait. The smaller board shows your rival. Turn the phone sideways to see both side by side. Either player can pause. A dropped connection pauses the game and reserves your place for 30 seconds. Return in the same tab to resume.

**Highest score wins.** Each board shows the current points. Clearing two matching roads at once earns 400 points, three earns 900 and four earns 1,600. Reaching the ring or falling in locks in your points. The other player can keep scoring until they finish or the 60-second clock expires. Equal scores replay the round.

When your bird reaches the ring or falls, your phone follows your rival’s board. Tap **Cheer!** to send a heart and a chirp.

- **Golden towel**. Be the first bird to cross the road carrying the towel to earn one Sabotage. If both birds get there together, the towel moves to another road.
- **Sabotage**. Clearing three or more matching roads at once also earns a use. While both birds are running, tap Sabotage and choose a highlighted rival road to turn it clockwise. On one screen, pick from the copy that appears on your side.
- **Rescue**. After a splash, tap Rescue once to bridge the next stretch of open water in your rival’s path. It works during a gap warning too. A bridge can’t extend past the edge of the board.
- **Emotes**. Tap Emotes to laugh, look shocked, get angry or celebrate. Both players can react while playing or watching.

The host sets the number of wins in Options. Online scores stay in the room, separate from local saves. Leaving ends the room. Rooms also close when the server restarts or after ten minutes of inactivity between rounds.

## Run the game server

Use Node 24.2 or later. Run `npm ci`, then `npm test` and `npm start`. The compiled game is in `dist/`. HTTP and WebSocket traffic share `PORT` (default 10000). The server provides `/healthz` and accepts same-origin game connections at `/vs`. Run one instance because matches live in memory.

## iPhone Home Screen

1. Open [Ripple Run](https://ripple-run.onrender.com/) in Safari. The [GitHub Pages edition](https://sheldonite.github.io/ripple-run/) supports single-device play.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open it once from the new icon while online and wait for **Ready offline** at the bottom of the title screen.

After that it opens full screen with no connection. Updates arrive the next time you open it online. The Home Screen game keeps its own save, separate from Safari. To bring a Safari save over, use **Options → Save & backup** in both.

## Controls

Any tap, click, key or button starts the game from the title screen. Hints change to match whatever you used last. **Options → Controls** lists everything in the game.

| | Pick a road | Turn clockwise / back | Slide | Run | Pause |
|---|---|---|---|---|---|
| **Touch** | Tap it | Tap | Swipe | Hold Boost | Pause button |
| **Mouse** | Click it | Click / right-click | Drag | Hold Boost | Pause button |
| **Keyboard** | Arrows or W A S D | Enter or E / Q | Shift + arrows | Hold Space | Esc or P |
| **Controller** | Stick or D-pad | Right / left button | Hold bottom button | Hold a shoulder | Start |

Two people can share one keyboard in VS Mode. Ripple uses W A S D, Q and E to turn, left Shift to slide and Space to run. Puddle uses the arrows, comma and period to turn, right Shift to slide and slash to run.

## Clear Mode

Ripple drops in as an egg, pecks its way out and never stops walking. The pond is 6 × 6. There are ten ponds, from Garden pond to Starry sea. Pick Easy, Normal or Hard on the mode screen.

1. **Tap to turn.** Every tap turns a road one quarter clockwise. Hold **Boost** to run.
2. **Slide to push** a road, or a whole line, into open water. The bird's own road moves too. A blocked road makes the bird turn back.
3. **Link colors.** Cross at least two roads of one color. They turn white and vanish when the color changes. A number over the bird counts the chain. Longer chains score far more and give back time.
4. **Catch the ring.** Clear the target to drop the life ring, then slide it into the bird's path. The next pond starts by itself. Empty the whole pond first for 100,000 points.

At an edge the road rocks and **Warning!** flashes. Fill the gap before the bird falls. When the clock runs out the bird sprints, and every road it leaves sinks without counting. You can still reach a ring that is already out.

You start with one bird and two in reserve. A fall uses one and restarts the pond with your score kept. After the last bird you get one **Continue**, which keeps the pond but resets the score. High scores go into the ranking under three initials. Finish pond ten for the ending. Finish without a continue for a small change to the title screen.

## Other modes

- **Beginner** has three short lessons with unlimited tries.
- **VS Mode** puts two 4 × 4 boards on one or two phones. Clear ten roads to release your ring. Once both runs end, the player with more points earns a star. Tied scores replay. Points reset each round. Set one, two or three wins in Options.
- **Extras** holds the 24 island puzzles, stage select for practice, personal records, the opening and the ending.

**Options** sets difficulty, VS wins, music, sounds, vibration and the **Retro look**, which draws the game in chunky pixels with faint scan lines and dresses the score bar, buttons and menus like an old console, with arcade lettering. Turn it off for smooth artwork.

## Sound test

Tap **Pause → Sound test** to listen without running down the clock. Choose a track, move the Music and Sounds sliders independently, or select any of 42 effects and tap **Test**. A level of zero mutes that channel. The game keeps these settings on the device and includes them in backups.

In **Automatic**, Clear Mode and the lessons play *Skipjack Shuffle*, Versus plays *Buoy Blitz*, and the island puzzles play *Lantern Cove*. Selecting a track keeps it across modes. The game plays each tune with local Web Audio instruments. Music and effects work offline after the first load.

## Personal records

Tap your score or choose **Pause → Personal records**. Checking records freezes the clock.

- **Scores** shows your top ten runs overall or on Easy, Normal or Hard. Your current run appears as soon as you score. Retries and later stages update the same entry. Starting a new run keeps the old score. Earlier runs win a tie.
- **Times** shows your fastest finish for each stage by difficulty. Hold Boost to chase a faster time. Pauses don't count.
- **Islands** lists the fewest moves for each puzzle you've cleared and your longest Rapids streak.

Results show how much you improved or how close you are to your best. Lessons and two-player matches stay separate from your solo scores. An earlier high score with no recorded date or difficulty appears in the overall list.

Records stay on this device and work offline. Use **Pause → Save & backup** to keep a separate copy of scores, progress and settings. Restoring a backup replaces the current save. Your browser and home-screen app may use separate storage. If so, copy the save between them.

## Offline play and saves

The game automatically saves progress, unfinished boards and settings in this browser. A run resumes paused, so you can get your bearings. Clearing site data will erase local saves. Use **Pause → Save & backup** to keep a copy or transfer it to another device.

This repository contains the ready-to-play web build. The game uses local artwork, original synthesized sound effects and three original instrumental scores composed in code. Font licenses are included in the media folder.
