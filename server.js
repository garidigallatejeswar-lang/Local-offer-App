const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "Public")));
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "Public", "index.html"));
});

let sseClients = [];

// Initial sample offers
let offers = [
  {
    id: 1,
    category: "Vegetables & Fruits",
    name: "Fresh Fruit Combo Bag (2kg - High Stock)",
    offerPrice: 40,
    normalPrice: 100,
    stock: 32,
    area: "Boys Hostel Gate 2",
    lat: 14.1695,
    lng: 79.1360,
    zone: "instant",
    endTime: Date.now() + 2 * 3600 * 1000
  },
  {
    id: 2,
    category: "Meat & Chicken",
    name: "Fresh Skinless Chicken (1kg Evening Clearance)",
    offerPrice: 140,
    normalPrice: 220,
    stock: 15,
    area: "Main Market Rush Circle",
    lat: 14.1590,
    lng: 79.1390,
    zone: "instant",
    endTime: Date.now() + 1.5 * 3600 * 1000
  },
  {
    id: 3,
    category: "Supermarket",
    name: "Kids Toy Cars & Board Games (50% Off)",
    offerPrice: 199,
    normalPrice: 400,
    stock: 18,
    area: "City Center Mall - Ground Floor",
    lat: 14.1810,
    lng: 79.1300,
    zone: "halfday",
    endTime: Date.now() + 6 * 3600 * 1000
  },
  {
    id: 4,
    category: "High Demand",
    name: "Hostel Snack Pack & Instant Noodles Box",
    offerPrice: 99,
    normalPrice: 160,
    stock: 40,
    area: "College Bus Stop Mart",
    lat: 14.1715,
    lng: 79.1330,
    zone: "halfday",
    endTime: Date.now() + 5 * 3600 * 1000
  },
  {
    id: 5,
    category: "Livestock",
    name: "Healthy Nellore Sheep (Direct Farmer Sale)",
    offerPrice: 8500,
    normalPrice: 11000,
    stock: 4,
    area: "Highway Cattle Shandy Ground",
    lat: 14.2090,
    lng: 79.1500,
    zone: "halfday",
    endTime: Date.now() + 6 * 3600 * 1000
  }
];

function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function refreshTimers() {
  const now = Date.now();
  offers.forEach((offer) => {
    if (offer.endTime <= now && offer.zone === "halfday" && offer.stock > 0) {
      offer.endTime = now + 3 * 3600 * 1000;
    }
  });
}

function broadcastEvent(eventType, payload) {
  const data = JSON.stringify({ type: eventType, payload });
  sseClients.forEach((client) => {
    client.res.write(`data: ${data}\n\n`);
  });
}

// Live Real-Time Stream
app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const clientId = Date.now();
  sseClients.push({ id: clientId, res });

  req.on("close", () => {
    sseClients = sseClients.filter((c) => c.id !== clientId);
  });
});

// Get Offers (with 2km GPS filtering & sorting)
app.get("/api/offers", (req, res) => {
  refreshTimers();
  const { lat, lng, radius, category } = req.query;
  let results = [...offers];

  if (lat && lng) {
    const userLat = parseFloat(lat);
    const userLng = parseFloat(lng);

    results = results.map((offer) => ({
      ...offer,
      distanceKm: calculateDistanceKm(userLat, userLng, offer.lat, offer.lng)
    }));

    if (radius) {
      results = results.filter((o) => o.distanceKm <= parseFloat(radius));
    }

    results.sort((a, b) => a.distanceKm - b.distanceKm);
  }

  if (category && category !== "All") {
    results = results.filter((o) => o.category === category);
  }

  res.json({ offers: results });
});

// Post New Offer
app.post("/api/offers", (req, res) => {
  const { category, name, offerPrice, normalPrice, stock, area, lat, lng, zone } = req.body;

  if (!name || !offerPrice || !stock) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const durationHours = zone === "instant" ? 2 : 6;
  const newOffer = {
    id: Date.now(),
    category: category || "Vegetables & Fruits",
    name: String(name).trim(),
    offerPrice: Number(offerPrice),
    normalPrice: Number(normalPrice) || Math.round(Number(offerPrice) * 1.4),
    stock: Number(stock),
    area: area ? String(area).trim() : "Nearby Market Zone",
    lat: lat !== undefined ? Number(lat) : 14.1685,
    lng: lng !== undefined ? Number(lng) : 79.1365,
    zone: zone === "halfday" ? "halfday" : "instant",
    endTime: Date.now() + durationHours * 3600 * 1000
  };

  offers.unshift(newOffer);
  broadcastEvent("NEW_OFFER", newOffer);
  res.status(201).json({ offer: newOffer });
});

// Claim Deal (Reduce Stock)
app.patch("/api/offers/:id/claim", (req, res) => {
  const id = Number(req.params.id);
  const offer = offers.find((o) => o.id === id);

  if (!offer || offer.stock <= 0) {
    return res.status(400).json({ error: "Unavailable" });
  }

  offer.stock -= 1;
  broadcastEvent("STOCK_UPDATED", offer);
  res.json({ offer });
});

// Re-center sample offers when testing with real user GPS
app.post("/api/sync-demo-gps", (req, res) => {
  const { lat, lng } = req.body;
  if (lat && lng) {
    const offsets = [
      [0.0025, 0.0010],
      [-0.0080, 0.0040],
      [0.0140, -0.0050],
      [0.0045, -0.0020],
      [0.0420, 0.0150]
    ];
    offers.forEach((o, idx) => {
      if (offsets[idx]) {
        o.lat = lat + offsets[idx][0];
        o.lng = lng + offsets[idx][1];
      }
    });
  }
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
