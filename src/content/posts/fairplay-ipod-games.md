---
title: "Cracking the iPod's 20 year old game DRM"
author: "The Click Wheel Files"
pubDatetime: 2026-12-13T00:00:00Z
featured: true
draft: false
tags:
  - iPod
  - FairPlay
  - DRM
  - Reverse Engineering
  - AES
description: "How the iPod Click Wheel game DRM actually works"
---

![Two iPod Classics playing click wheel games: Bomberman on a silver iPod and Pinball on a black one](../../assets/images/ipod-clickwheel-games.jpg)

<p style="margin-top: -1.5rem; font-size: 0.75rem; text-align: center;">Source: <a href="https://arstechnica.com/gaming/2024/11/ipod-fans-evade-apples-drm-to-preserve-54-lost-clickwheel-era-games/">Ars Technica</a></p>

I loved the original iPods; they're actually how I learned to code! A lot of people learned to code in school while I originally learned C to make games for iPod Linux. Learning to hack the iPod at an early age gave me a lifelong love for hacking and software engineering and I couldn't be more grateful for the little device. Even now, my PS5, iPhone Duo, Switch 2, Kindle, and more are all hacked in one way or another. In all these years, though, one thing about the iPod bothered me more than it should have: the click wheel games.

The iPod click wheel games were a fun idea for Apple's extremely popular mp3 player. Apple sold them through iTunes from 2006 to around 2011 and squeezed some pretty impressive games onto a 320×240 screen and a strange scroll wheel input device. There were real ports of *Peggle*, *Zuma*, *Bomberman*, etc. There were also licensed original games like *Sims DJ* and *LOST*. Apple's first version of *Texas Hold'em* was also on the platform! 

The games arrived at the tail end of the Click Wheel era; the iPod Classic was the last to run them and then the whole category quietly vanished. Most of the games were never decrypted. Someone [decrypted 20 of the games in 2006](https://archive.org/details/ipod-click-wheel-games-archive) and also cracked the iPod 5G and 5.5G firmwares to support loading them but the method to do so was never released. Separetly, the [iPod Click Wheel Preservation Project](https://github.com/Olsro/ipodclickwheelgamespreservationproject) did a phenomenal job figuring out how iPod owners could install all of the games they amassed onto their own iPods and play them. Unfortunately, both of these avenues  meant the games were locked behind a hardware requirement. I helped out on the [Fliwheel](https://github.com/xXJSONDeruloXx/fliwheel) iPod emulator so the decrypted games would be able to be run on modern machines and also worked on some [native recomps](https://github.com/DogParty/iPodClickWheelRecomps) (which are all the rage) for some of the games.

Knowing that there were still 36 games out there that weren't able to be played on modern hardware, I knew there was more to do. So I spent a couple weeks with Claude (and GLM and Deepseek) aiming to learn about how the innerworkings of Apple's old FairPlay DRM system for the games worked. Below is what I discovered.

> **TL;DR** — The iPod game DRM is a key-delivery system, not a magic cipher. A
> device keybag (199 keys across the iPod Click Wheel Preservation Project's 12 accounts) and a signed `.sinf` license feed a
> custom 27×9, table-driven cipher that outputs a perfectly ordinary AES-128 key and
> IV; the game itself is AES-128-CBC. Roughly 80–90% of the instructions are a
> SHA-1-style integrity gate on validating that the encrypted game's data is valid.
> The license fields are bound by being mixed into a state machine, not by
> a signature check in the key path; the 128-byte signature is store-side — the
> device's `.sinf` parser never reads it. The keybag is unwrapped per account by a
> raw modular exponentiation on a 512-bit prime modulus (`e=65537`), and the 16-byte
> per-entry keys come from an obfuscated byte-wise builder fed by that account
> secret.

**There are two ways to read this.** If you're new to DRM, you should read straight through; every term is explained the first time it appears. I promise you'll learn at least a couple new things :) If you already know your AES from your RSA, the interesting parts are the one custom cipher in §4, the decoy in §5, the state-machine binding in §6, the RSA red herring in §8, and the cost asymmetry in §10.

---

## 1. DRM, in plain English

Imagine a locked box. Inside it is a game. The box is a **cipher**: a mathematical
scramble that turns readable data (**plaintext**) into unreadable data
(**ciphertext**). To open the box you need a **key**: a short secret number.

Here is the thing people get wrong about DRM: the box is not the secret. Modern
ciphers are public, peer-reviewed, and effectively unbreakable when used correctly.
The secret is **how the key is delivered**. Most DRM systems can be boiled down into two things:

1. A **content cipher**: usually something standard and fast, like AES
2. A **key delivery and binding system**: who is allowed to get the key, and what
   the key is tied to.

FairPlay is Apple's family of such systems. The name covers a lot of history and
several different designs: the music FairPlay that arrived with the iTunes Music
Store in 2003, later versions with much heavier obfuscation, and the iPod game
variant we're talking about here. They are *not* the same algorithm. This article is only about the
iPod Click Wheel **games**. I'm sure there are many articles about Apple's original music DRM but that honestly didn't really interest me.

---

## 2. The system at a glance

Here is the whole thing before we get into the weeds:

```
Device GUID (Globally Unique Identifier)
    │
    ▼
12 account records  ── raw modexp mod N
    │                  (N 512-bit prime, e = 65537, d = e⁻¹ mod (N−1))
    ▼
per-entry keybag  ── 199 × 16-byte keys (account secret + entry data)
    │
    │  +  .sinf license (user, key index, iviv, righ, name, priv)
    ▼
per-game key derivation  ──  27 × 9 rounds over a rolling 16-byte state
    │
    ▼
AES-128 key + IV
    │
    ▼
AES-128-CBC decrypt  ──  the game executable
```

And wrapped around all of it:

```
SHA-1-style integrity digest over the encrypted executable
    └─ checked by a "validator" that is ~80–90% of the instruction count
```

That last box took awhile for me to figure out. Most of the code I had to reverse engineer was
**not the key path**. It's just a check that the encrypted game is the one Apple
shipped. In simpler terms, it was a gate rather than a lock.

Let me define the pieces.

### What is a keybag?

A **keybag** is a table of keys. The test iPod's keybag holds **199 16 byte keys across 12
accounts**. It is built at boot from two files, `iEKInfo` and
`IC-Info.sidb`, plus the device's **GUID** (the iPod's equivalent of a serial number).

The keys are not stored in the clear. The boot unwraps the account material first:
it makes **12 modular-exponentiation calls, one per account**, on 1024-bit inputs.
That input is the body of the account's **`sess` atom** (`size=0x94`, `type=1`): 128
bytes copied verbatim.
The per-session record (`U`) holds five 512-bit bignums: the modulus `N`, the
private exponent `d = e⁻¹ mod (N−1)` with `e = 65537`, and three session constants.
`N` is not stored in the firmware or keybag files; the boot builds `U` at runtime
(`0x56AA8`). `N` is **prime** (it passes 24 rounds of Miller–Rabin; it is not a
semiprime), and for all 12 calls the output satisfies `out mod N == w^d mod N`. So the
account unwrap is a **raw RSA-style permutation on a prime modulus** (no padding), not
a semiprime RSA-1024.
The 16-byte per-entry keys are then produced downstream by the keybag-builder chain
`0x1C600 -> 0x22434 -> 0x12768 -> 0x34DEC` (These are unnamed functions). The **final** key byte is written by `0x1C600` at `0x1D014` as `5 × (205 × state_byte) mod 256` and `205 × 5 = 1025 ≡ 1`,
so the obfuscation **cancels to an identity copy** of the state buffer.

The builder looks like another cipher until I mapped its control flow. After that I noticed that it mostly isn't one. The top-level boot routine (`0x4AF18`) is a 49 state jumptable
dispatcher that branches on values from the `IC-Info.sidb` record. Mapped out, it
becomes a fixed prologue, a short byte-copy loop and an epilogue. The copy loop's
index arithmetic is dressed up but cancels (`215 × 231 ≡ 1 (mod 256)`,
`231 × 240 − 144 ≡ 0 (mod 256)`), leaving the same plain affine index into both
buffers (`0xa748eb7f × i + 0xcbf2387e`). The first stage I mapped of the
`IC-Info.sidb` → keybag builder is a single 256-byte substitution table at
`0x10839cf0`: `out[i] = T[in[i]]`, again with cancelling index math
(`251 × 51 = 12801 ≡ 1 (mod 256)`), writing a 16-byte block into the in-memory
keybag header. Its input is a stack buffer, not a direct slice of `IC-Info.sidb`, so
the earlier container stages are still open.

`0x1C600` loops over the keys with a 128-byte `sess` pass and 16-iteration loops;
`0x34DEC` runs a set of byte loops, including two ~23,500-iteration passes. The
straight-line arithmetic around them has odd multipliers that come in modular-inverse
pairs (in `0x1C600`, `3908508769 × 1889568673 ≡ 1 mod 2³²`) and state indices stored
offset by fixed biases. It is obfuscated bookkeeping around byte-wise mixing, not a
standard cipher, and the lifted boot handles it stage by stage to get all 199 keys.

One consequence matters early: because `N` is prime and `e` is public,
`d` is computable from `N` (it is just `e⁻¹ mod (N−1)`). The exponent is not a
secret. The binding that matters is the device state that builds `N` and the
session constants, plus the GUID check that gates the boot — flip one GUID bit and
it aborts before a single multiply.

### What is a license?

Every game executable (`BBD_6976107.bin`) has a companion license,
`BBD_6976107.bin.sinf`. It is a small nested container:

```
sinf
  frma   format
  schm   scheme ("itun")
  schi   the signed payload:
    user       account id
    key        key index into the keybag
    iviv       16-byte value
    righ       rights/metadata block
    name       buyer name
    priv       432 bytes of license material
  sign   128-byte signature
```

`schi` is what binds the game to a purchase: account, key index, and the 432-byte
`priv` blob. `sign` is a 128-byte signature — the size of an RSA-1024 signature.
It is a **store-side** signature. The device reads the file, hands the buffer to the
license/key-expand path (`0x11574` → `0x16E3C`), and never references the `sign` tag at
all. That distinction matters later.

---

## 3. The game data is just AES

Once the device has the per-game key and IV, the game executable is just standard
**AES-128-CBC**. There isn't a custom cipher or a stream cipher hiding in there. It's
AES with a 16-byte key and a 16-byte IV.

A couple quick definitions first, since I use these terms a few times:

- An **IV** (initialization vector) is a starting block that makes identical
  plaintexts encrypt differently. In **CBC** (cipher block chaining), each block is
  XORed with the previous ciphertext before encryption, so the blocks chain together.
- A **word** is 4 bytes (or 32 bits). AES key schedules are built out of 32-bit
  words which is why the layout below counts them that way.
- A **key schedule** is the set of round keys AES derives from the 16-byte key.
  AES-128 uses 11 round keys (one before the rounds, then one per round).

What the DRM's key derivation outputs is a **standard AES-128 key schedule, written
out in an unusual order**:

- words 0..43 are the normal AES-128 expansion of the 16-byte content key
- words 44..47 are the raw 16-byte key itself
- words 48..83 are rounds 1..9 premultiplied by `InvMixColumns` (the T-table
  decryption layout)
- the IV is stored as 16 bytes that get multiplied by `0xC7` (mod 256)

So the DRM isn't replacing AES. It's a key-delivery system that produces a normal AES
key, and all the custom stuff happens before AES even starts.

---

## 4. The one custom cipher

This is where Apple's own crypto shows up. The per-game key comes from two things:

- the account key from the keybag (the `valu` selected by `user` and the key index)
- the license material in the `.sinf` file

The derivation has a pretty specific shape:

- the license blob `priv` is **432 bytes = 27 × 16**
- the loop runs **243 times = 27 × 9**
- the state is **one rolling 16-byte buffer**, not 27 independent blocks
- the license is absorbed **one byte at a time**, with the destination index cycling
  through the 16 state bytes

If you're new to ciphers, I like to think of it as a tumbler lock with 27 stages. Each
stage mixes the 16-byte state nine times with a fixed recipe and takes a 16-byte
snapshot. Between stages the next 16 bytes of the license get folded in, one at a
time. After all 27 stages, the snapshots feed into the AES key schedule. Here's a
simplified version:

```python
state = seed(valu)                 # 16 bytes, one seed per account key
for p in range(27):
    for s in range(9):             # 243 sub-iterations total
        state = mix(state)         # table lookups + odd multipliers + rotations
    emit state as pass block p     # 16-byte snapshot; 27 blocks = 432 bytes
    absorb 16 license bytes into state   # one byte at a time, dest 0..15
key, iv = pack_aes_schedule(...)   # from windows in the 27 pass blocks
```

(That's just the shape. The license bytes are folded in at each pass boundary, 16 per
pass, and the 243 sub-iterations are the mixing steps in between.)

Inside each sub-iteration the state goes through a table-driven mix. The constants
are all **odd** 32-bit multipliers, so they're invertible modulo 2³². The main lookup
table is 256 entries of 32-bit words whose low byte is a permutation of 0..255.
That's the signature of a **T-table**: an S-box with a linear mixing step folded into
the table. An **S-box** is just a small substitution table, and it's how ciphers add
non-linearity.

I tested the tables and a couple structural facts fell out:

1. **Every one of the 16 row maps is a permutation of 0..255.** The row indices are
   themselves a permutation of 0..15, so the row stage is a byte-wise bijection. It's
   invertible and one-to-one.
2. **There is no intra-round diffusion.** If you flip one state byte, exactly one of
   the 16 row outputs changes. **Diffusion** is the property where one input bit
   changes many output bits, and here it only happens across the 243 sub-iterations.

So I ended up classifying it as a **table-driven, byte-wise, SPN-like keyed
construction**, not a one-way hash. I proved the row stage is invertible but didn't
prove the quarter stage or the full 243-round composition is, though the fixed
substitution tables, odd multipliers and permutations make it block-cipher-shaped. It
isn't AES or any other standard cipher I could match. It's Apple's own.

---

## 5. The decoy

This is the part that took me the longest to figure out.

Roughly **80–90% of the instructions** in a game launch aren't the key derivation.
They're an integrity scan: a SHA-1-style digest over the encrypted executable, checked
against the digest in the game's `Manifest.plist`.

It's expensive on purpose. It samples the ciphertext and runs a lot of compression
rounds, which made static analysis pretty miserable. From a crypto standpoint
it's a **gate**. It doesn't feed into the key at all. If you skip it,
every key and IV still comes out correct.

Just for good measure, I measured it (heh). Removing it took the 56 game batch from about **1.03 billion
instructions to about 103 million**. That's a 10× speedup with byte-identical keys.
Out of everything I found, that was the most useful fact: the hard part wasn't the
secret, it was the anti-tamper.

There's a lesson about DRM economics in there too. Vendors spend a lot of effort on
anti-tamper because it makes the first hour of analysis expensive. But it doesn't
change the security of the key. You can walk around a gate. You can't walk around a
proper key hierarchy.

---

## 6. What the license actually binds

The key does **not** depend on the encrypted game bytes. It depends on the account
key and the license. You can see this two ways:

- Removing the integrity validator from above changes the instruction count but **not the keys**
- Swapping only the `.sinf` file (same game data, different license) **changes the
  key**

That means the "DRM binds the key to the content" story is backwards. The bytes are
encrypted with a key that comes from the purchase (account + license), and the digest
is a separate check that the bytes are the ones Apple shipped.

The license fields themselves are bound tightly. I tested this by having Deepseek mutate one atom at
a time and re-deriving from the same checkpoint:

| mutated | result |
|---|---|
| `sign` | unchanged key |
| `frma`, `schm` | unchanged key |
| `priv` (any byte) | derivation fails |
| `key ` (index) | fails |
| `iviv`, `name`, `righ` (any byte) | derivation fails |

It looks like a signature check at first but it isn't one. When I instrumented every read
during the derivation, I found that every `schi` field is consumed and mixed into the
state machine: `priv` 880 reads, `righ` 160, `name` 43, `iviv` 16, and `user`/`key` 12
each. **`sign` is read zero times.**

So the check is really the data-dependent control flow itself. The license fields feed
the state, the state selects a handler in a computed-goto dispatcher, and a tampered
field sends the machine down a path that never produces the output. There's no
separate `memcmp` of a signature at that point.

I checked the load-time question four ways. The launcher's five file I/O helpers have
a 32 function closure with no RSA or hash verifier. Every path from the launcher's 61
`bl` targets to a verifier runs through `0x11574` (the key path) and the RSA
parser on that path handles the keybag `vers` container not the game license. A
disassembly scan of the entire parse/key-expand region (`0x11574..0x737C8`, 402,004
bytes) finds the `sign` tag word materialized **zero** times, with **zero** pointers
to a `"sign"` string and **zero** raw `"sign"` byte sequences. The decisive test was
dynamic: Deepseek ran the firmware's own `0x11574` path (including the launcher's call and
parse) on a copied game with the `sign` body flipped. The plaintext was
**byte-identical** while flipping `iviv` or `priv` failed with
`null context`. Therefore the signature is store-side.

The keybag entries have a `sign` field too, and it's empty: a 20 byte atom made up of
a type tag and eight zero bytes, identical in every entry I checked. It isn't a hash
or a truncated signature so the keybag entries aren't authenticated by it. Any
protection has to come from the `iEKInfo` container and the boot's own device checks.

---

## 7. The multiple VM myth

When I originally started reversing the code, I thought it contained many layers of VMs.
After spending weeks looking into it, I realized that that's not quite right.

What's actually there is **code obfuscation** not a cryptographic VM:

- computed-goto state machines (one dispatcher I mapped has 299 handlers)
- jump tables and inline data that disassemble as plausible but wrong instructions
- two different SHA-1 paths (one for the integrity digest, one for the license)
- per-byte arithmetic obfuscation in the caller

Analyzing it required an ARM emulator so it *felt* like nested VMs. But the
crypto underneath is conventional at the edges: AES for the payload and a per-account
RSA-style permutation for key delivery. There's exactly one bespoke cipher in the
middle. The "layers" are a shell around a fairly normal crypto core, not a stack of
virtual machines. Thank God because that would have made this article way harder to understand and thus write. Unfortunately, I think it would have made it more interesting...

---

## 8. How I cracked it

I didn't find the key by digging through memory. I rebuilt the interpreter as a model,
one piece at a time, and checked each piece against the machine.

1. **Remove the validator.** I ran from a checkpoint after the integrity scan and
   stopped before the key path. The keys were unchanged, and the work dropped by 10×.
2. **Lift the 243×16 loop.** I replaced the row update, the quarter stage, and the
   sub-iteration with Python, then checked them register-for-register against the
   machine.
3. **Dedupe the corpus.** The 116 `(executable, .sinf)` pairs reduce to 2,903 basic
   blocks and the loop is the same code for every game.
4. **Lift the boot bignum.** The keybag build uses a software big-integer chain. I
   replaced the primitives with Python ints, reproduced the 199 keys byte-for-byte
   without an ARM interpreter, and checked the per-account exponentiation directly
   (`out mod N == w^d mod N`).
5. **Solve the key schedule.** The 27×9 loop was turned into pure Python. The output became a
   standard AES-128 schedule and the payload decrypted with AES-128-CBC.

The part I was happiest with is the end state: a fresh machine can go from the inputs
(firmware, `iEKInfo`, `IC-Info.sidb`, GUID, and a `.sinf`) to the plaintext game, with
**no interpreter in the loop** for the key path and **199/199** keybag keys matching
the reference cache. Unfortunately, I don't feel comfortable sharing my code out of fear of legal reprecussions but I'm sure someone can take this article and whip something up for their own personal backups!

### A note on the bignum and RSA

The firmware does contain an RSA-style modular exponentiation but not where the
folklore puts it. The lifted boot makes exactly **12 calls** to it, one per account,
each on a **1024-bit** input. The session record is five 512-bit bignums:

- `N`: the modulus, **512-bit and prime** (not a semiprime)
- `d = e⁻¹ mod (N−1)` with `e = 65537`: the private exponent
- three runtime session constants, built from the same device state

For **all 12 calls**, the output satisfies

```text
out mod N == w^d mod N
```

That's a raw RSA-style permutation on a prime modulus applied **per-account**. It
isn't a textbook RSA-1024 container and it isn't the 16-byte entry unwrap. The 198
known `(wrapped, unwrapped)` pairs are 16 bytes each and satisfy neither
`m^e mod N = c` nor `c^d mod N = m` because the 16-byte keys are produced
downstream by the state machine from the account secret.

And because `N` is prime and `e` is public, `d` is derivable from `N`. The exponent seemed like a secret but i's just obfuscation. The device binding lives in how `N` and the session
constants are built not in the RSA math.

I think negative results like this are worth stating plainly. It's more interesting (and more honest) to say what I proved and what I didn't. It might also help someone some day, I dunno.

---

## 9. Why this matters

The iPod game DRM is a good example of how uneven the cost of DRM can be

- **Bulk data** uses cheap, standard AES.
- **Key delivery** is the custom part with a per-account exponentiation plus a
  bespoke 27×9 cipher
- **The anti-tamper** is deliberately expensive (80–90% of the cycles!) even though it
  doesn't protect the key

The weakness is the same one you see in a lot of embedded DRM. The key hierarchy is
only as strong as the device's ability to keep the account secret. The RSA step
doesn't add much on its own, since the modulus is prime and the private exponent is
derivable from it. The real binding is the device-derived session material and the
license state. Once you understand the keybag, the per-game derivation is
deterministic, and the license is the only per-game binding. The digest gate makes the
first day of reverse engineering painful, but it doesn't change the math.

There's also a nice design lesson in the license binding. Instead of a separate
signature check in the key path, Apple folded the license fields into the state that
drives the control flow. Tampering doesn't just fail a comparison; it walks the machine into
a path that never finishes. That's harder to patch out than the traditional `if (sig != expected) return;`.

---

## 10. What I still don't know

Two things are still open:

1. **The earlier container stages behind `sess`.** The 1024-bit input is the account's
   `sess` atom body (tag `sess`, `size=0x94`, `type=1`), copied big-endian. I've
   mapped the first stage that turns `IC-Info.sidb` into the keybag: a 256-byte
   substitution table at `0x10839cf0`, with cancelling `251 × 51` index math. But its
   input is a stack buffer, so the container stages that produce the in-memory `sess`
   field and feed that stage aren't rewritten by hand yet.
2. **A compact formula for the per-entry mix.** I know how it works in practice:
   `0x1C600` writes the final key at `0x1D014`, the value is the state byte (the
   `205 × 5 = 1025 ≡ 1` factor cancels), and the state buffer is built by the
   `0x1C600 -> 0x22434 -> 0x12768 -> 0x34DEC` chain. A `0x54630` 16-byte state chain and the `×169 mod 256` blocks run alongside it. The lifted boot path is fully structured Python now, with the
   jump-table dispatch gone and the arithmetic reduced to named operations. It's an
   intentionally obfuscated byte-wise program, not an unidentified standard cipher.
   What I still don't have is a one-line algebraic formula for the 16-byte key without
   running those loops.

I'm not counting the `.sinf` `sign` as an open question anymore. `0x225594` → `0x2255B0`
is the file-read loop into the buffer; the license/key-expand path (`0x11574` →
`0x16E3C`) never references the `sign` tag, the launcher's I/O helpers contain no
verifier, and the full load path decrypts identically with a mutated sign (while
`iviv`/`priv` fail). It's a store-side signature.

I checked everything else in this article byte-for-byte against the machine.

---

## 11. Epilogue

The iPod game library is small, weird, and finite: a few dozen titles, a handful of
genres, a small screen, and one wheel. It deserves better preservation than "here is an
`.ipg` you can only open if you spend $200 on an old iPod." The DRM was never
unbreakable. It was just undocumented, obfuscated, and wrapped in a very expensive
decoy. Once you see the shape (a keybag, a signed license, one custom 27×9 cipher, and
AES at the edges), it stops being a wall and becomes more of a puzzle.

The first time I watched the validator fall away and the same keys come out, I smiled
from ear to ear. All that code, all those state machines, and the actual secret was a
16-byte key and a very stubborn loop. That's a lot of DRMs in a nutshell: a lot of smokescreen
around a small, sharp idea.

I still love the iPod. I even love it a little more now that I know what the games were
hiding :)

---

*Scope note: this article describes the iPod Click Wheel **game** FairPlay (`.sinf` +
`iEKInfo`/`IC-Info.sidb`), not iTunes music FairPlay or later iOS versions. The numbers
(56 games, 116 pairs, 12 accounts, 199 keys) come from a 12-account corpus. The
per-account exponentiation (`out mod N == w^d mod N`, `N` a 512-bit
prime, `e=65537`, `d=e⁻¹ mod (N−1)`), and the 1024-bit input `w` is the `sess` atom
body, read big-endian. The remaining pieces are the earlier container stages
that produce the in-memory `sess` field and a compact closed form for the per-entry
`0x1C600`/`0x34DEC` mix; everything else above was verified byte-for-byte.*