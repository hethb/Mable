# Mable

Mable is a software prototype for camera glasses that help people with dementia. A phone camera or a video file stands in for the glasses.

- **Names familiar faces.** When someone you've saved appears, it says who they are and shows a card.
- **Remembers where things were.** It notes phones, cups, bottles, books, remotes and bags, with a picture.
- **Two memories.** Short-term holds where things were and what happened for 3 days, then fades. Long-term keeps people, usual places and caregiver facts until removed.
- **Shows what it sees.** The Seeing tab lists every face and object in view, how sure the model is, and what memory does with it.
- **Answers when tapped.** Tap the view and ask "where is my phone?", "who is this?" or "what day is it?". You can also type.
- **Research lane.** A simulated ear-EEG signal, marked whenever someone is recognized or a question is asked. Exports to CSV.

## Run it

Needs Node 22 or newer.

```sh
npm install
npm run dev
```

Open the **Network** `https://` address on a phone on the same wifi. The certificate is self-signed, so the browser warns you once; continue past it. Phones only allow camera access over https.

`npm install` also downloads the object model (12 MB, from Hugging Face). If that fails, it prints where to save the file. Faces work without it.

### AI memory and answers (optional)

```sh
cp .env.example .env.local   # add ANTHROPIC_API_KEY, then restart
```

Then turn on **AI memory and answers** in Setup. This adds keys, glasses, wallets and other things the on-device model has no category for, plus open questions. It also describes the whole scene and notes activities. It sends a still frame to Claude at most every 12 seconds, only when the scene changes, and one with each question that can't be answered from saved memory. Those questions also send saved memories, including names and facts. Anyone on your wifi can reach the dev server, and so use your key, while it is running.

## Two memories

| | Short-term | Long-term |
| --- | --- | --- |
| Holds | Sightings with pictures, visits, questions, activities (AI only) | People, usual places, facts from the caregiver |
| Lasts | 3 days (`SHORT_TERM_DAYS`) | Until removed |
| Answers | "I saw your keys on the couch, 5 minutes ago" | "The usual place is on the hook" |

Each sighting's place is also filed in long-term memory, without its picture. The same place on two different days becomes the usual one. Until then it is only the last known place. "Where is" questions try short-term first, then long-term.

These are two stores with different rules, not two trained neural networks. Recognition itself uses pretrained models.

## How it works

| Part | File | Notes |
| --- | --- | --- |
| Face and object detection | `src/core/vision.ts` | face-api and MediaPipe, both in the browser |
| Deciding who it is | `src/core/faces.ts` | 3 of 5 frames must agree; one face per name; lookalikes stay unnamed |
| Both memories | `src/core/memory.ts` | Turns boxes into "on the table, in the kitchen", learns usual places, fades old sightings |
| Answers without AI | `src/core/answer.ts` | Saved facts always answer first |
| Everything together | `src/core/engine.ts` | Camera loop, storage, asking |
| Claude API | `server/api.ts` | Keeps the key off the phone |
| Ear signal | `src/core/signal.ts` | Implement `SignalSource` to connect real hardware |

`npm test` runs the logic tests.

## Privacy

Video is never saved. Face signatures, small pictures and history stay in the browser's storage. Faces that aren't saved are never stored as signatures, but people can appear in the small pictures of objects. The page is blocked from contacting any server but its own, which also stops MediaPipe's usage logging.

## Known limits

- Usual places depend on matching wording. AI may word the same spot differently each day, in which case only the room is learned.
- Old short-term entries are removed when the app opens, records something new or is asked a question, not while it is closed.
- **Recognition can be wrong.** The match cutoff (0.45) was set from a handful of photos. Tune it on your own footage before anyone relies on it, especially with siblings, poor light and masks.
- The ear signal is synthetic. It shows the workflow and says nothing about a real brain.
- It never says whether a medication was taken.
- Nothing connects to Meta glasses yet.
- This is a prototype, not a medical device. Real users would need consent from the wearer and the people recognized, and face recognition laws vary by place.
