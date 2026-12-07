const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
require('dotenv').config();
const verifyToken = require('./middleware/verifyToken');

const app = express();
const port = process.env.PORT || 5000;

const clientUrl = (process.env.CLIENT_URL || 'http://localhost:3000').replace(
  /\/$/,
  ''
);

const allowedOrigins = [
  clientUrl,
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json());

let clientInstance;
let dbInstance;

async function getCollections() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is not configured in environment variables.');
  }
  if (!clientInstance) {
    clientInstance = new MongoClient(mongoUri);
  }
  if (!dbInstance) {
    await clientInstance.connect();
    dbInstance = clientInstance.db('socialServeDB');
  }
  return {
    eventsCollection: dbInstance.collection('events'),
    joinedEventsCollection: dbInstance.collection('joinedEvents'),
  };
}

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateEventPayload(body) {
  const {
    title,
    description,
    eventType,
    thumbnailUrl,
    location,
    eventDate,
  } = body;

  if (!title || !title.trim() || title.trim().length < 3) {
    return { error: 'Event title must be at least 3 characters long.' };
  }
  if (!description || !description.trim() || description.trim().length < 10) {
    return { error: 'Event description must be at least 10 characters long.' };
  }
  if (!eventType || !eventType.trim()) {
    return { error: 'Event type is required.' };
  }
  if (!thumbnailUrl || !isValidHttpUrl(thumbnailUrl.trim())) {
    return { error: 'A valid thumbnail image URL is required.' };
  }
  if (!location || !location.trim()) {
    return { error: 'Event location is required.' };
  }

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const today = getTodayDateString();
  if (!eventDate || !datePattern.test(eventDate) || eventDate <= today) {
    return { error: 'Event date must be a valid future date.' };
  }

  return {
    data: {
      title: title.trim(),
      description: description.trim(),
      eventType: eventType.trim(),
      thumbnailUrl: thumbnailUrl.trim(),
      location: location.trim(),
      eventDate,
    },
  };
}

app.get('/', (req, res) => {
  res.send('Social Development Events Server is running');
});

app.get('/api/auth-check', verifyToken, (req, res) => {
  res.json({
    ok: true,
    user: {
      id: req.user.sub,
      email: req.user.email,
    },
  });
});

app.get('/api/events/recent', async (req, res) => {
  try {
    const { eventsCollection } = await getCollections();
    const today = getTodayDateString();

    const recentEvents = await eventsCollection
      .find({ eventDate: { $gte: today } })
      .sort({ eventDate: 1 })
      .limit(6)
      .toArray();

    res.json(recentEvents);
  } catch (error) {
    console.error('Error fetching recent upcoming events:', error);
    res.status(500).json({ message: 'Failed to load recent upcoming events' });
  }
});

app.get('/api/events', async (req, res) => {
  try {
    const { eventsCollection } = await getCollections();
    const today = getTodayDateString();
    const query = { eventDate: { $gte: today } };

    const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    if (type && type !== 'All') {
      query.eventType = type;
    }

    const search =
      typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [
        { title: regex },
        { location: regex },
        { eventType: regex },
        { description: regex },
      ];
    }

    const upcomingEvents = await eventsCollection
      .find(query)
      .sort({ eventDate: 1 })
      .toArray();

    res.json(upcomingEvents);
  } catch (error) {
    console.error('Error fetching upcoming events:', error);
    res.status(500).json({ message: 'Failed to load upcoming events' });
  }
});

app.get('/api/events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }

    const { eventsCollection } = await getCollections();
    const event = await eventsCollection.findOne({ _id: new ObjectId(id) });

    if (!event) {
      return res.status(404).json({ message: 'Event not found.' });
    }

    res.json(event);
  } catch (error) {
    console.error('Error fetching event details:', error);
    res.status(500).json({ message: 'Failed to load event details.' });
  }
});

app.get('/api/my-events', verifyToken, async (req, res) => {
  try {
    const { eventsCollection } = await getCollections();
    const myEvents = await eventsCollection
      .find({ creatorEmail: req.user.email })
      .sort({ eventDate: 1 })
      .toArray();

    res.json(myEvents);
  } catch (error) {
    console.error('Error fetching user events:', error);
    res.status(500).json({ message: 'Failed to load your created events.' });
  }
});

app.post('/api/events', verifyToken, async (req, res) => {
  try {
    const validation = validateEventPayload(req.body);
    if (validation.error) {
      return res.status(400).json({ message: validation.error });
    }

    const newEvent = {
      ...validation.data,
      creatorEmail: req.user.email,
      creatorName: req.user.name || '',
      createdAt: new Date(),
    };

    const { eventsCollection } = await getCollections();
    const result = await eventsCollection.insertOne(newEvent);

    res.status(201).json({
      insertedId: result.insertedId,
      event: { ...newEvent, _id: result.insertedId },
    });
  } catch (error) {
    console.error('Error creating event:', error);
    res.status(500).json({ message: 'Failed to create event.' });
  }
});

app.patch('/api/events/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }

    const { eventsCollection, joinedEventsCollection } = await getCollections();
    const existingEvent = await eventsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!existingEvent) {
      return res.status(404).json({ message: 'Event not found.' });
    }

    if (existingEvent.creatorEmail !== req.user.email) {
      return res.status(403).json({
        message: 'Forbidden: You can only update your own events.',
      });
    }

    const validation = validateEventPayload(req.body);
    if (validation.error) {
      return res.status(400).json({ message: validation.error });
    }

    const updatedFields = {
      ...validation.data,
      updatedAt: new Date(),
    };

    await eventsCollection.updateOne(
      { _id: new ObjectId(id), creatorEmail: req.user.email },
      { $set: updatedFields }
    );

    await joinedEventsCollection.updateMany(
      { eventId: id },
      { $set: validation.data }
    );

    res.json({
      message: 'Event updated successfully.',
      event: { ...existingEvent, ...updatedFields },
    });
  } catch (error) {
    console.error('Error updating event:', error);
    res.status(500).json({ message: 'Failed to update event.' });
  }
});

app.delete('/api/events/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }

    const { eventsCollection, joinedEventsCollection } = await getCollections();
    const existingEvent = await eventsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!existingEvent) {
      return res.status(404).json({ message: 'Event not found.' });
    }

    if (existingEvent.creatorEmail !== req.user.email) {
      return res.status(403).json({
        message: 'Forbidden: You can only delete your own events.',
      });
    }

    const result = await eventsCollection.deleteOne({
      _id: new ObjectId(id),
      creatorEmail: req.user.email,
    });

    await joinedEventsCollection.deleteMany({ eventId: id });

    res.json({
      deletedCount: result.deletedCount,
      message: 'Event deleted successfully.',
    });
  } catch (error) {
    console.error('Error deleting event:', error);
    res.status(500).json({ message: 'Failed to delete event.' });
  }
});

app.get('/api/joined-events', verifyToken, async (req, res) => {
  try {
    const { joinedEventsCollection } = await getCollections();
    const joinedEvents = await joinedEventsCollection
      .find({ userEmail: req.user.email })
      .sort({ eventDate: 1 })
      .toArray();

    res.json(joinedEvents);
  } catch (error) {
    console.error('Error fetching joined events:', error);
    res.status(500).json({ message: 'Failed to load joined events.' });
  }
});

app.get('/api/joined-events/status/:eventId', verifyToken, async (req, res) => {
  try {
    const { eventId } = req.params;
    const { joinedEventsCollection } = await getCollections();

    const existing = await joinedEventsCollection.findOne({
      eventId,
      userEmail: req.user.email,
    });

    res.json({ joined: Boolean(existing) });
  } catch (error) {
    console.error('Error checking join status:', error);
    res.status(500).json({ message: 'Failed to check join status.' });
  }
});

app.post('/api/joined-events', verifyToken, async (req, res) => {
  try {
    const { eventId } = req.body;
    if (!eventId || !ObjectId.isValid(eventId)) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }

    const { eventsCollection, joinedEventsCollection } = await getCollections();
    const event = await eventsCollection.findOne({ _id: new ObjectId(eventId) });

    if (!event) {
      return res.status(404).json({ message: 'Event not found.' });
    }

    const today = getTodayDateString();
    if (event.eventDate < today) {
      return res.status(400).json({ message: 'Cannot join a past event.' });
    }

    const existingJoin = await joinedEventsCollection.findOne({
      eventId: event._id.toString(),
      userEmail: req.user.email,
    });

    if (existingJoin) {
      return res.status(409).json({ message: 'You have already joined this event.' });
    }

    const joinRecord = {
      eventId: event._id.toString(),
      title: event.title,
      description: event.description,
      eventType: event.eventType,
      thumbnailUrl: event.thumbnailUrl,
      location: event.location,
      eventDate: event.eventDate,
      creatorEmail: event.creatorEmail,
      userEmail: req.user.email,
      userName: req.user.name || '',
      joinedAt: new Date(),
    };

    const result = await joinedEventsCollection.insertOne(joinRecord);

    res.status(201).json({
      insertedId: result.insertedId,
      joinedEvent: { ...joinRecord, _id: result.insertedId },
    });
  } catch (error) {
    console.error('Error joining event:', error);
    res.status(500).json({ message: 'Failed to join event.' });
  }
});

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
}

module.exports = app;
