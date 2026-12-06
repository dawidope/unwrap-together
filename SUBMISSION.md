# Unwrap Together: submission

**Name:** Unwrap Together

**One-liner:** Wrap a photo and a note as a box or a Christmas piñata, send a link, and open it together live — from anywhere.

**URL:** https://unwrap-together.netlify.app
**Try it alone:** https://unwrap-together.netlify.app/demo (and https://unwrap-together.netlify.app/demo?mode=box)

**Netlify team:** Dawid Wenderski’s team
**Theme:** Gifting
**Primitive:** Netlify Server

## How Netlify Server is used

- WebSocket rooms hold both people's live state, one room per gift.
- The server decides the seats and the ribbon release, counts every piñata hit and its damage, and picks the shared burst seed, so both screens see the same explosion.
- It sets up a live video and voice call between the two people: the call itself goes peer to peer (WebRTC), and the server only relays the call setup (signalling), and only between the two seats. When the two devices can't connect directly, both the picture (a ~10 fps camera flipbook) and the voice (16 kHz) go through Netlify Server instead, between the two seats only. Video and voice are never stored.

Supporting detail:

- Room snapshots go to Netlify Blobs as the opening moves and before shutdown, so an opening survives a server restart or scale-to-zero and resumes in the same phase.
- In the demo, a server-side elf bot holds the giver's end, so a judge can play alone. A phone that opens the QR link takes the seat over from the elf.
- The server pings every 25 s, and a dead seat is freed so the room pauses (or the elf returns). The client reconnects with backoff, and on a restart notice it reconnects at once.
- Rate limits per IP and hour: 20 gifts and, counted apart, 120 demo gifts. Call signalling, flipbook frames and voice chunks are size-capped and rate-limited per client.
- Privacy: as in any video call, a direct call shows each side's network address to the other.

## What it is

Unwrap Together lets you wrap a photo and a note as a paper-wrapped box or a seven-point Christmas piñata, then send a link. The other person opens it with you, live, even from another city. In the box, you both pull the ribbon at once until it lets go, then the recipient peels the paper away. In the piñata, the giver holds the rope while the recipient swings, and every hit cracks the star until it bursts in slow motion. Either way the photo develops as a polaroid with your note. The recipient's reaction clip is recorded on their own device and goes nowhere unless they choose to send it: a contact strip and two equal buttons ask first.

## How to judge it in 2 minutes

1. Open https://unwrap-together.netlify.app/demo. You are the recipient and an elf holds the rope.
2. Swipe across the star to swing. It takes about ten good hits; the last one bursts it in slow motion.
3. The photo develops as a polaroid with the note.
4. Optional: scan the QR on the page with a phone to take over the rope from the elf.
5. Try `/demo?mode=box`: drag your end of the ribbon until it releases, then peel the paper.

## The posadas note

The seven-point star piñata is a Mexican Christmas tradition of las posadas (16–24 December). Traditionally its seven points are said to stand for the seven deadly sins, breaking it blindfolded for faith overcoming temptation, and the falling sweets for blessings. Unwrap Together turns that shared moment into something two people can do apart.

## Built with

Vite, React 19, three.js / React Three Fiber, Netlify Server, Netlify Blobs. All 3D, sounds (Web Audio) and the demo photo are made for this project: no third-party assets (fonts: Google Fonts, OFL).

No accounts, no login, free.
