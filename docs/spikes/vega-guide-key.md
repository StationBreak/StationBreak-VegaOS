# Vega: the remote's Guide key (#520)

**Result: a non-fit, from Amazon's docs. Not measured on a stick.**

Fire opens and closes its guide with the Guide key (`LiveKeys.kt`, `Key.Guide`). On Vega the key opens Amazon's own guide and
the app is never told (Phil's stick photo notes, 12-14).

Amazon's [TVEventHandler page](https://developer.amazon.com/docs/react-native-vega/0.72/using_tveventhandler.html) lists
what an app can receive: `up`, `down`, `left`, `right`, `select`, `back`, `menu`, `playpause`, `skip_backward`, `skip_forward`,
`page_up`, `page_down`, `page_left`, `page_right`, `info`, `more`, `channel_up`, `channel_down`. There is no Guide key. The page
also says a handler cannot override default Vega behaviour. I found no manifest privilege or API that claims a key the system
keeps. The 0.83 version of that page did not load, so the list is from 0.72.

Decision: the port does not try to claim it. Back opens our guide (and the Menu key its menu), as the first-visit note says.
`GUIDE_KEY` in `app/src/live/liveKeys.ts` stays for a platform that does send `guide`; it is harmless on the stick.

Look again when: a newer Vega SDK lists a Guide event, or Amazon says an app can claim it.
