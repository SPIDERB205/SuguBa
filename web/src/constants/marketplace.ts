export const orderStatus: Record<string, string> = {
  PENDING: 'En attente',
  CONFIRMED: 'Confirmée',
  DELIVERING: 'En livraison',
  DELIVERED: 'Livrée',
  CANCELLED: 'Annulée',
};

export const marketImages = {
  market: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=900&q=85',
  delivery: 'https://images.unsplash.com/photo-1526367790999-0150786686a2?auto=format&fit=crop&w=700&q=85',
  grocery: 'https://images.unsplash.com/photo-1543168256-418811576931?auto=format&fit=crop&w=500&q=80',
  fashion: 'https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?auto=format&fit=crop&w=500&q=80',
  food: 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=500&q=80',
  tech: 'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=500&q=80',
  express: 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=500&q=80',
  textile: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=700&q=85',
};

export const categories = [
  { name: 'Épicerie & Marché', image: marketImages.grocery },
  { name: 'Mode & Artisanat', image: marketImages.fashion },
  { name: 'Restaurants & Repas', image: marketImages.food },
  { name: 'Électronique', image: marketImages.tech },
  { name: 'Livraison Express', image: marketImages.express },
];
