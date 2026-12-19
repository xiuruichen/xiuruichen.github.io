# Iron Skies

[Fly in your browser](https://xiuruichen.github.io/ironskies/)

Pick an aircraft under **Modern** or **Classic**. Choose **Duel** for one AI opponent or **Scramble** to lead three wingmen against eight opponents. A room switches the game to a free-for-all with human pilots, a live leaderboard and automatic respawns.

## Play with friends

1. Select **Create** and **Copy invite link**. Share that link with your group. Friends can also enter your room code and click **Join**.
2. Wait for their callsigns to appear in the hangar. Pick your aircraft and each press **Take off**. Friends can join an ongoing fight.
3. Hold **Tab** for standings. The highest kill count leads. Return to the hangar with **P** to switch aircraft or leave the room. In multiplayer, opening the menu leaves your aircraft vulnerable once the brief spawn shield expires.

Rooms use WebRTC through Trystero. Use the same site and game version. Allow a few seconds for peer discovery. If a callsign never appears, try leaving and rejoining or switching networks. A network blocking WebRTC or public signalling relays can prevent pilots from connecting. Anyone with the code can join.

## Controls

| Action | Desktop |
| --- | --- |
| Steer | Move the mouse and let the sight follow the circle. R recentres it. |
| Pitch or roll | W / S and A / D |
| Throttle and boost | Shift / Ctrl or wheel. Hold B for afterburner. |
| Guns and zoom | Left mouse / Space to fire. Hold right mouse to zoom. |
| Missiles | Q cycles weapons, number keys select directly, F launches. |
| Target | X cycles pilots. Otherwise the sight favours hostiles near your nose. |
| Countermeasures | V releases flares and chaff together. |
| View, menu and sound | C, P and M |
| Scoreboard | Hold Tab |

On iPhone, rotate to landscape, allow motion controls to steer by tilting or drag to steer. Hold the view to fire guns. Tap MSL to launch, hold it to cycle, use TGT to change targets, FLR to defend, AB to boost and RANK for the leaderboard.

## Air combat

Keep the target near your sight until the lock completes. IR missiles follow heat. Semi-active radar missiles need your continued radar lock. Active radar missiles can acquire a target after release. When threatened, turn across the incoming missile, let go of boost and deploy countermeasures.

The scope is heading-up. Red contacts are hostile, blue contacts are friendly, yellow marks incoming missiles and the cyan circle is the rearm gate. Distant contacts stay on the rim. Fly through the gate at 1,200 m to reload guns, missiles and countermeasures. Each pilot has an independent 28-second cooldown.

## Hosting

Serve this directory from HTTPS or localhost with JavaScript modules and WebGL 2 enabled. The game is static. Aircraft and libraries are bundled. Room discovery and online play require internet access. See [aircraft credits](models/jets/CREDITS.md) and the [Trystero license](vendor/trystero.LICENSE).
