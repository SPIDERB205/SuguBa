export function withProductRatings<
  T extends { reviews?: Array<{ rating: number }> },
>(products: T[]) {
  return products.map(({ reviews, ...product }) => {
    if (!reviews) return product;

    return {
      ...product,
      ratingAverage: reviews.length
        ? Number(
            (
              reviews.reduce((sum, review) => sum + review.rating, 0) /
              reviews.length
            ).toFixed(1),
          )
        : null,
      ratingCount: reviews.length,
    };
  });
}
