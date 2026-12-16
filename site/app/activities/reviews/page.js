import ReviewsList from "../../../components/activities/ReviewsList";

export const metadata = {
  title: "Product reviews | Activities | DeeDyte",
  robots: { index: false, follow: false },
};

export default function ActivityReviewsPage() {
  return <ReviewsList />;
}
