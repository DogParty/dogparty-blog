import { defineAstroPaperConfig } from "./src/types/config";

export default defineAstroPaperConfig({
  site: {
    url: "https://dogparty.dev/",
    title: "DogParty's Blog",
    description:
      "Reverse-engineering notes on the iPod Click Wheel game FairPlay system.",
    author: "The Click Wheel Files",
    ogImage: "default-og.jpg",
    lang: "en",
    timezone: "America/New_York",
    dir: "ltr",
  },
  posts: {
    perPage: 4,
    perIndex: 4,
  },
  features: {
    lightAndDarkMode: true,
    dynamicOgImage: true,
    showArchives: true,
    showBackButton: true,
    editPost: {
      enabled: false,
    },
    search: "pagefind",
    toc: true,
  },
  socials: [
    {
      name: "github",
      url: "https://github.com/DogParty",
      linkTitle: "DogParty on GitHub",
    },
    {
      name: "mail",
      url: "mailto:lottery-91astern@icloud.com",
      linkTitle: "Email me",
    },
  ],
  shareLinks: [
    { name: "x", url: "https://x.com/intent/post?url=" },
    { name: "mail", url: "mailto:?subject=See%20this%20post&body=" },
  ],
});
