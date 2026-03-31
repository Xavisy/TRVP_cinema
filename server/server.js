const express = require('express');
const cors = require('cors');
require('dotenv').config();


const path = require('path');

//app.use(cors());
//app.use(express.json());


const pool = require('./db');

const app = express();

app.use(cors());
app.use(express.json());

app.use(express.static(path.join(__dirname, '../client')));

const TECHNICAL_BREAK_MINUTES = 15;
const MAX_TICKETS_PER_PERSON = 5;

function toMySQLDateTime(value) {
  const date = new Date(value);

  if (isNaN(date.getTime())) {
    return null;
  }

  const pad = (num) => String(num).padStart(2, '0');

  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

function hasTimeConflict(newStart, newDurationMinutes, existingStart, existingDurationMinutes, technicalBreakMinutes) {
  const newEnd = addMinutes(newStart, newDurationMinutes);
  const existingEnd = addMinutes(existingStart, existingDurationMinutes);

  const newCanBeBeforeExisting = addMinutes(newEnd, technicalBreakMinutes) <= existingStart;
  const existingCanBeBeforeNew = addMinutes(existingEnd, technicalBreakMinutes) <= newStart;

  return !(newCanBeBeforeExisting || existingCanBeBeforeNew);
}

async function getSessionWithHall(sessionId) {
  const [rows] = await pool.query(
    `
    SELECT
      s.id,
      s.movie_title,
      s.start_datetime,
      s.duration_minutes,
      s.hall_id,
      h.name AS hall_name,
      h.capacity AS hall_capacity
    FROM sessions s
    JOIN halls h ON s.hall_id = h.id
    WHERE s.id = ?
    `,
    [sessionId]
  );

  return rows[0] || null;
}

async function getTotalBookedTickets(sessionId) {
  const [rows] = await pool.query(
    `
    SELECT COALESCE(SUM(tickets_count), 0) AS total
    FROM bookings
    WHERE session_id = ?
    `,
    [sessionId]
  );

  return Number(rows[0].total);
}

app.get('/', (req, res) => {
  res.send('Cinema server is running');
});

app.get('/api/test-db', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT 1 AS result');
    res.json({
      message: 'Подключение к БД работает',
      data: rows
    });
  } catch (error) {
    console.error('DB test error:', error);
    res.status(500).json({
      message: 'Ошибка подключения к БД',
      error: error.message
    });
  }
});

app.get('/api/halls', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT id, name, capacity
      FROM halls
      ORDER BY id
    `);

    res.json(rows);
  } catch (error) {
    console.error('Get halls error:', error);
    res.status(500).json({
      message: 'Не удалось получить список залов',
      error: error.message
    });
  }
});

app.get('/api/sessions', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        s.id,
        s.movie_title,
        s.start_datetime,
        s.duration_minutes,
        s.hall_id,
        h.name AS hall_name,
        h.capacity AS hall_capacity
      FROM sessions s
      JOIN halls h ON s.hall_id = h.id
      ORDER BY s.start_datetime ASC
    `);

    res.json(rows);
  } catch (error) {
    console.error('Get sessions error:', error);
    res.status(500).json({
      message: 'Не удалось получить список сеансов',
      error: error.message
    });
  }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const { movieTitle, startDateTime, durationMinutes, hallId } = req.body;

    if (!movieTitle || !String(movieTitle).trim()) {
      return res.status(400).json({
        message: 'Название фильма обязательно'
      });
    }

    if (!startDateTime) {
      return res.status(400).json({
        message: 'Дата и время сеанса обязательны'
      });
    }

    if (!durationMinutes || Number(durationMinutes) <= 0) {
      return res.status(400).json({
        message: 'Продолжительность должна быть больше 0'
      });
    }

    if (!hallId || Number(hallId) <= 0) {
      return res.status(400).json({
        message: 'Необходимо выбрать зал'
      });
    }

    const startDate = new Date(startDateTime);

    if (isNaN(startDate.getTime())) {
      return res.status(400).json({
        message: 'Некорректная дата и время сеанса'
      });
    }

    const [hallRows] = await pool.query(
      'SELECT id, name, capacity FROM halls WHERE id = ?',
      [Number(hallId)]
    );

    if (hallRows.length === 0) {
      return res.status(404).json({
        message: 'Выбранный зал не найден'
      });
    }

    const [existingSessions] = await pool.query(
      `
      SELECT id, movie_title, start_datetime, duration_minutes, hall_id
      FROM sessions
      WHERE hall_id = ?
      `,
      [Number(hallId)]
    );

    for (const session of existingSessions) {
      const existingStart = new Date(session.start_datetime);

      const conflict = hasTimeConflict(
        startDate,
        Number(durationMinutes),
        existingStart,
        Number(session.duration_minutes),
        TECHNICAL_BREAK_MINUTES
      );

      if (conflict) {
        return res.status(400).json({
          message: `Сеанс пересекается по времени с другим сеансом в этом зале. Требуется техническая пауза ${TECHNICAL_BREAK_MINUTES} мин.`
        });
      }
    }

    const mysqlDateTime = toMySQLDateTime(startDateTime);

    const [result] = await pool.query(
      `
      INSERT INTO sessions (movie_title, start_datetime, duration_minutes, hall_id)
      VALUES (?, ?, ?, ?)
      `,
      [
        String(movieTitle).trim(),
        mysqlDateTime,
        Number(durationMinutes),
        Number(hallId)
      ]
    );

    const [createdRows] = await pool.query(
      `
      SELECT
        s.id,
        s.movie_title,
        s.start_datetime,
        s.duration_minutes,
        s.hall_id,
        h.name AS hall_name,
        h.capacity AS hall_capacity
      FROM sessions s
      JOIN halls h ON s.hall_id = h.id
      WHERE s.id = ?
      `,
      [result.insertId]
    );

    res.status(201).json({
      message: 'Сеанс успешно создан',
      data: createdRows[0]
    });
  } catch (error) {
    console.error('Create session error:', error);
    res.status(500).json({
      message: 'Не удалось создать сеанс',
      error: error.message
    });
  }
});

app.put('/api/sessions/:id', async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const { movieTitle, startDateTime, durationMinutes, hallId } = req.body;

    if (!sessionId) {
      return res.status(400).json({ message: 'Invalid session ID' });
    }

    if (!movieTitle || !String(movieTitle).trim()) {
      return res.status(400).json({ message: 'Movie title is required' });
    }

    if (!startDateTime) {
      return res.status(400).json({ message: 'Start datetime is required' });
    }

    if (!durationMinutes || Number(durationMinutes) <= 0) {
      return res.status(400).json({ message: 'Duration must be > 0' });
    }

    if (!hallId || Number(hallId) <= 0) {
      return res.status(400).json({ message: 'Hall is required' });
    }

    const startDate = new Date(startDateTime);

    const [existing] = await pool.query(
      'SELECT * FROM sessions WHERE id = ?',
      [sessionId]
    );

    if (existing.length === 0) {
      return res.status(404).json({ message: 'Session not found' });
    }

    const [hallRows] = await pool.query(
      'SELECT * FROM halls WHERE id = ?',
      [Number(hallId)]
    );

    if (hallRows.length === 0) {
      return res.status(404).json({ message: 'Hall not found' });
    }

    const [otherSessions] = await pool.query(
      `
      SELECT * FROM sessions
      WHERE hall_id = ? AND id != ?
      `,
      [Number(hallId), sessionId]
    );

    for (const s of otherSessions) {
      const existingStart = new Date(s.start_datetime);

      const conflict = hasTimeConflict(
        startDate,
        Number(durationMinutes),
        existingStart,
        Number(s.duration_minutes),
        TECHNICAL_BREAK_MINUTES
      );

      if (conflict) {
        return res.status(400).json({
          message: 'Time conflict with another session in this hall'
        });
      }
    }

    const mysqlDateTime = toMySQLDateTime(startDateTime);

    await pool.query(
      `
      UPDATE sessions
      SET movie_title = ?, start_datetime = ?, duration_minutes = ?, hall_id = ?
      WHERE id = ?
      `,
      [
        String(movieTitle).trim(),
        mysqlDateTime,
        Number(durationMinutes),
        Number(hallId),
        sessionId
      ]
    );

    res.json({ message: 'Session updated successfully' });

  } catch (error) {
    console.error('Update session error:', error);
    res.status(500).json({
      message: 'Failed to update session',
      error: error.message
    });
  }
});

app.delete('/api/sessions/:id', async (req, res) => {
  try {
    const sessionId = Number(req.params.id);

    if (!sessionId) {
      return res.status(400).json({ message: 'Invalid session ID' });
    }

    const [existing] = await pool.query(
      'SELECT * FROM sessions WHERE id = ?',
      [sessionId]
    );

    if (existing.length === 0) {
      return res.status(404).json({ message: 'Session not found' });
    }

    await pool.query(
      'DELETE FROM sessions WHERE id = ?',
      [sessionId]
    );

    res.json({ message: 'Session deleted successfully' });

  } catch (error) {
    console.error('Delete session error:', error);
    res.status(500).json({
      message: 'Failed to delete session',
      error: error.message
    });
  }
});

app.get('/api/sessions/:sessionId/bookings', async (req, res) => {
  try {
    const sessionId = Number(req.params.sessionId);

    if (!sessionId) {
      return res.status(400).json({
        message: 'Invalid session ID'
      });
    }

    const session = await getSessionWithHall(sessionId);

    if (!session) {
      return res.status(404).json({
        message: 'Session not found'
      });
    }

    const [rows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE session_id = ?
      ORDER BY id
      `,
      [sessionId]
    );

    res.json(rows);
  } catch (error) {
    console.error('Get bookings error:', error);
    res.status(500).json({
      message: 'Failed to get bookings',
      error: error.message
    });
  }
});

app.post('/api/sessions/:sessionId/bookings', async (req, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const { fullName, ticketsCount } = req.body;

    if (!sessionId) {
      return res.status(400).json({
        message: 'Invalid session ID'
      });
    }

    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({
        message: 'Full name is required'
      });
    }

    if (!ticketsCount || !Number.isInteger(Number(ticketsCount)) || Number(ticketsCount) <= 0) {
      return res.status(400).json({
        message: 'Tickets count must be a positive integer'
      });
    }

    const normalizedFullName = String(fullName).trim();
    const requestedTickets = Number(ticketsCount);

    if (requestedTickets > MAX_TICKETS_PER_PERSON) {
      return res.status(400).json({
        message: `One person cannot book more than ${MAX_TICKETS_PER_PERSON} tickets`
      });
    }

    const session = await getSessionWithHall(sessionId);

    if (!session) {
      return res.status(404).json({
        message: 'Session not found'
      });
    }

    const [existingBookingRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE session_id = ? AND full_name = ?
      `,
      [sessionId, normalizedFullName]
    );

    const currentTotalBooked = await getTotalBookedTickets(sessionId);

    if (existingBookingRows.length > 0) {
      const existingBooking = existingBookingRows[0];
      const newPersonalTotal = Number(existingBooking.tickets_count) + requestedTickets;

      if (newPersonalTotal > MAX_TICKETS_PER_PERSON) {
        return res.status(400).json({
          message: `Ticket limit exceeded. Maximum is ${MAX_TICKETS_PER_PERSON} per person`
        });
      }

      if (currentTotalBooked + requestedTickets > Number(session.hall_capacity)) {
        return res.status(400).json({
          message: 'Not enough seats in the hall'
        });
      }

      await pool.query(
        `
        UPDATE bookings
        SET tickets_count = ?
        WHERE id = ?
        `,
        [newPersonalTotal, existingBooking.id]
      );

      const [updatedRows] = await pool.query(
        `
        SELECT id, full_name, tickets_count, session_id
        FROM bookings
        WHERE id = ?
        `,
        [existingBooking.id]
      );

      return res.status(200).json({
        message: 'Existing booking updated, tickets were merged',
        data: updatedRows[0]
      });
    }

    if (currentTotalBooked + requestedTickets > Number(session.hall_capacity)) {
      return res.status(400).json({
        message: 'Not enough seats in the hall'
      });
    }

    const [result] = await pool.query(
      `
      INSERT INTO bookings (full_name, tickets_count, session_id)
      VALUES (?, ?, ?)
      `,
      [normalizedFullName, requestedTickets, sessionId]
    );

    const [createdRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE id = ?
      `,
      [result.insertId]
    );

    res.status(201).json({
      message: 'Booking created successfully',
      data: createdRows[0]
    });
  } catch (error) {
    console.error('Create booking error:', error);
    res.status(500).json({
      message: 'Failed to create booking',
      error: error.message
    });
  }
});

app.put('/api/bookings/:id', async (req, res) => {
  try {
    const bookingId = Number(req.params.id);
    const { fullName, ticketsCount } = req.body;

    if (!bookingId) {
      return res.status(400).json({
        message: 'Invalid booking ID'
      });
    }

    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({
        message: 'Full name is required'
      });
    }

    if (!ticketsCount || !Number.isInteger(Number(ticketsCount)) || Number(ticketsCount) <= 0) {
      return res.status(400).json({
        message: 'Tickets count must be a positive integer'
      });
    }

    const normalizedFullName = String(fullName).trim();
    const newTicketsCount = Number(ticketsCount);

    if (newTicketsCount > MAX_TICKETS_PER_PERSON) {
      return res.status(400).json({
        message: `One person cannot book more than ${MAX_TICKETS_PER_PERSON} tickets`
      });
    }

    const [bookingRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE id = ?
      `,
      [bookingId]
    );

    if (bookingRows.length === 0) {
      return res.status(404).json({
        message: 'Booking not found'
      });
    }

    const booking = bookingRows[0];
    const session = await getSessionWithHall(booking.session_id);

    if (!session) {
      return res.status(404).json({
        message: 'Session not found'
      });
    }

    const [samePersonOtherBookingRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE session_id = ? AND full_name = ? AND id != ?
      `,
      [booking.session_id, normalizedFullName, bookingId]
    );

    if (samePersonOtherBookingRows.length > 0) {
      return res.status(400).json({
        message: 'Another booking for this person already exists in this session. Use merge logic through creation or transfer.'
      });
    }

    const totalBooked = await getTotalBookedTickets(booking.session_id);
    const totalWithoutCurrentBooking = totalBooked - Number(booking.tickets_count);

    if (totalWithoutCurrentBooking + newTicketsCount > Number(session.hall_capacity)) {
      return res.status(400).json({
        message: 'Not enough seats in the hall'
      });
    }

    await pool.query(
      `
      UPDATE bookings
      SET full_name = ?, tickets_count = ?
      WHERE id = ?
      `,
      [normalizedFullName, newTicketsCount, bookingId]
    );

    const [updatedRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE id = ?
      `,
      [bookingId]
    );

    res.json({
      message: 'Booking updated successfully',
      data: updatedRows[0]
    });
  } catch (error) {
    console.error('Update booking error:', error);
    res.status(500).json({
      message: 'Failed to update booking',
      error: error.message
    });
  }
});

app.delete('/api/bookings/:id', async (req, res) => {
  try {
    const bookingId = Number(req.params.id);

    if (!bookingId) {
      return res.status(400).json({
        message: 'Invalid booking ID'
      });
    }

    const [bookingRows] = await pool.query(
      `
      SELECT id
      FROM bookings
      WHERE id = ?
      `,
      [bookingId]
    );

    if (bookingRows.length === 0) {
      return res.status(404).json({
        message: 'Booking not found'
      });
    }

    await pool.query(
      `
      DELETE FROM bookings
      WHERE id = ?
      `,
      [bookingId]
    );

    res.json({
      message: 'Booking deleted successfully'
    });
  } catch (error) {
    console.error('Delete booking error:', error);
    res.status(500).json({
      message: 'Failed to delete booking',
      error: error.message
    });
  }
});

app.post('/api/bookings/:id/move', async (req, res) => {
  try {
    const bookingId = Number(req.params.id);
    const { targetSessionId } = req.body;

    if (!bookingId) {
      return res.status(400).json({
        message: 'Invalid booking ID'
      });
    }

    if (!targetSessionId || Number(targetSessionId) <= 0) {
      return res.status(400).json({
        message: 'Target session ID is required'
      });
    }

    const targetSessionIdNum = Number(targetSessionId);

    const [bookingRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE id = ?
      `,
      [bookingId]
    );

    if (bookingRows.length === 0) {
      return res.status(404).json({
        message: 'Booking not found'
      });
    }

    const booking = bookingRows[0];

    if (Number(booking.session_id) === targetSessionIdNum) {
      return res.status(400).json({
        message: 'Booking is already assigned to this session'
      });
    }

    const sourceSession = await getSessionWithHall(booking.session_id);
    const targetSession = await getSessionWithHall(targetSessionIdNum);

    if (!sourceSession) {
      return res.status(404).json({
        message: 'Source session not found'
      });
    }

    if (!targetSession) {
      return res.status(404).json({
        message: 'Target session not found'
      });
    }

    if (sourceSession.movie_title !== targetSession.movie_title) {
      return res.status(400).json({
        message: 'Booking can only be moved to a session of the same movie'
      });
    }

    const bookingTickets = Number(booking.tickets_count);

    const [existingTargetBookingRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE session_id = ? AND full_name = ?
      `,
      [targetSessionIdNum, booking.full_name]
    );

    const targetTotalBooked = await getTotalBookedTickets(targetSessionIdNum);

    if (existingTargetBookingRows.length > 0) {
      const existingTargetBooking = existingTargetBookingRows[0];
      const mergedTickets = Number(existingTargetBooking.tickets_count) + bookingTickets;

      if (mergedTickets > MAX_TICKETS_PER_PERSON) {
        return res.status(400).json({
          message: `Ticket limit exceeded. Maximum is ${MAX_TICKETS_PER_PERSON} per person`
        });
      }

      if (targetTotalBooked + bookingTickets > Number(targetSession.hall_capacity)) {
        return res.status(400).json({
          message: 'Not enough seats in the target hall'
        });
      }

      await pool.query(
        `
        UPDATE bookings
        SET tickets_count = ?
        WHERE id = ?
        `,
        [mergedTickets, existingTargetBooking.id]
      );

      await pool.query(
        `
        DELETE FROM bookings
        WHERE id = ?
        `,
        [bookingId]
      );

      const [updatedRows] = await pool.query(
        `
        SELECT id, full_name, tickets_count, session_id
        FROM bookings
        WHERE id = ?
        `,
        [existingTargetBooking.id]
      );

      return res.json({
        message: 'Booking moved successfully and merged with existing booking in target session',
        data: updatedRows[0]
      });
    }

    if (targetTotalBooked + bookingTickets > Number(targetSession.hall_capacity)) {
      return res.status(400).json({
        message: 'Not enough seats in the target hall'
      });
    }

    await pool.query(
      `
      UPDATE bookings
      SET session_id = ?
      WHERE id = ?
      `,
      [targetSessionIdNum, bookingId]
    );

    const [updatedRows] = await pool.query(
      `
      SELECT id, full_name, tickets_count, session_id
      FROM bookings
      WHERE id = ?
      `,
      [bookingId]
    );

    res.json({
      message: 'Booking moved successfully',
      data: updatedRows[0]
    });
  } catch (error) {
    console.error('Move booking error:', error);
    res.status(500).json({
      message: 'Failed to move booking',
      error: error.message
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});