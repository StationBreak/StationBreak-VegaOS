# Known issues in the beta

> DRAFT for Phil to edit. The wording is a first try, in plain words for testers; none of it is final, and nothing here is a promise of a fix or a date.

This is what we already know about. If you see something that is not on this list, please tell us.

## The guide is blank for the last hour of the broadcast day

**What you may see.** Late in the evening or overnight, if you scroll the guide to the end of the day (a little before 6 in the morning), the last hour can be empty. The listings for the next day are not there yet.

**What to expect.** Your channels keep playing as normal, and the guide fills in again once the day rolls over at 6 in the morning. Only the guide's last hour is affected.

(Refs #292)

## The guide jumps back to the show that is playing

**What you may see.** In the evening, you open the guide and start moving around, and a moment later the guide jumps back to the show that is playing now. You lose the cell you had selected, the time you had scrolled to and any information panel you had open. A button press in that moment is lost.

**What to do.** In the evening, give the guide a second or two after you open it before you move. This happens when the next day's listings finish loading while the guide is already on screen, so it is an evening thing.

(Refs #286)

## A channel stays on an error card after the server comes back

**What you may see.** If your server stops or loses its connection and then comes back, a channel that was showing the "Technical difficulties" card, or the channel's ident after it, can stay there until that show's time is over, even though the server is working again. Near the end of a show the channel moves on to the next one instead, and during a longer outage it can keep moving, so afterwards it may be hours ahead of the guide until you change channel. "Update library" during the outage says "The server had a problem. Nothing changed." and keeps your channels.

**What to do.** Change channel (press channel up or down) and come back, or wait for the next show to start, or leave the app and return. A card from a failed play has had one retry and does not try again by itself until then.

(Refs #408)

## A small library gives few channels, or none

**What you may see.** A channel needs about 12 hours of shows or films in its genre to fill. With a small library you may get only the general "Odds & Ends" channels, or in some cases no channels at all. When there are none, the screen says "No channels on the air yet" and the guide says "Nothing on the guide yet", without saying why.

**What to expect.** A larger library, with more shows and films in each genre, gives more channels. A message that explains an empty result is not built yet.

(Refs #123)

## The "Kids" label is missing on three older kids channels

**What you may see.** Three kids channels that were part of an older channel set (Lights Out, Tall Tales Club and Tiny Chefs) can show no "Kids" label in the guide, even though they are still treated as kids channels.

**What to expect.** As far as we know it is only the label: what these channels may air is decided separately. You will most likely not meet this in the beta, because it only affects saved copies of those older channels, and the beta does not save channel copies yet.

(Refs #265)
