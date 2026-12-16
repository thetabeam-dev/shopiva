import HomeHero from "../components/home/HomeHero";
import SubcategoryShowcase from "../components/home/SubcategoryShowcase";
import HomeTestimonials from "../components/home/HomeTestimonials";
import HomeFaq from "../components/home/HomeFaq";
import HomeChatbot from "../components/home/HomeChatbot";
import { listSubcategoryShowcase } from "../lib/storefrontProducts";
import { listHomeTestimonials } from "../lib/storefrontReviews";
import "./styles/home.css";

/** Refresh the sub-category showcase and reviews every 5 minutes. */
export const revalidate = 300;

export const metadata = {
  title: "DeeDyte — Making Commerce Safe For Everyone",
  description:
    "DeeDyte is a Nigerian marketplace for safer buying and selling. Escrow protection, vendor chat, and dispute tools. Available on Google Play and the App Store.",
  alternates: {
    canonical: "https://www.deedyte.com/",
  },
};

/**
 * Public homepage (`/`). The company story lives at `/about`.
 */
export default async function HomePage() {
  const [showcaseCards, testimonials] = await Promise.all([
    listSubcategoryShowcase(),
    listHomeTestimonials(),
  ]);

  return (
    <>
      <HomeHero />
      <SubcategoryShowcase cards={showcaseCards} />
      <HomeTestimonials reviews={testimonials} />
      <HomeFaq />
      <HomeChatbot />
    </>
  );
}
