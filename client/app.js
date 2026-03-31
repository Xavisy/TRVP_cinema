const API_BASE = '';

let halls = [];
let sessions = [];
let selectedSessionId = null;

const sessionsTableBody = document.getElementById('sessionsTableBody');
const bookingsTableBody = document.getElementById('bookingsTableBody');
const selectedSessionLabel = document.getElementById('selectedSessionLabel');
const openCreateBookingBtn = document.getElementById('openCreateBookingBtn');

const sessionModal = document.getElementById('sessionModal');
const bookingModal = document.getElementById('bookingModal');
const moveBookingModal = document.getElementById('moveBookingModal');

const sessionForm = document.getElementById('sessionForm');
const bookingForm = document.getElementById('bookingForm');
const moveBookingForm = document.getElementById('moveBookingForm');

const sessionModalTitle = document.getElementById('sessionModalTitle');
const bookingModalTitle = document.getElementById('bookingModalTitle');

const sessionIdInput = document.getElementById('sessionId');
const movieTitleInput = document.getElementById('movieTitle');
const startDateTimeInput = document.getElementById('startDateTime');
const durationMinutesInput = document.getElementById('durationMinutes');
const hallIdSelect = document.getElementById('hallId');

const bookingIdInput = document.getElementById('bookingId');
const bookingFullNameInput = document.getElementById('bookingFullName');
const bookingTicketsCountInput = document.getElementById('bookingTicketsCount');

const moveBookingIdInput = document.getElementById('moveBookingId');
const targetSessionIdSelect = document.getElementById('targetSessionId');

document.getElementById('openCreateSessionBtn').addEventListener('click', openCreateSessionModal);
document.getElementById('closeSessionModalBtn').addEventListener('click', closeSessionModal);

document.getElementById('openCreateBookingBtn').addEventListener('click', openCreateBookingModal);
document.getElementById('closeBookingModalBtn').addEventListener('click', closeBookingModal);

document.getElementById('closeMoveBookingModalBtn').addEventListener('click', closeMoveBookingModal);

sessionForm.addEventListener('submit', onSessionFormSubmit);
bookingForm.addEventListener('submit', onBookingFormSubmit);
moveBookingForm.addEventListener('submit', onMoveBookingFormSubmit);

function showError(error) {
  if (error?.message) {
    alert(error.message);
    return;
  }

  alert('An unexpected error occurred');
}

async function request(url, options = {}) {
  const response = await fetch(`${API_BASE}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    throw data;
  }

  return data;
}

function formatDateTime(value) {
  const date = new Date(value);
  return date.toLocaleString();
}

function toDateTimeLocalValue(value) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - offset * 60000);
  return localDate.toISOString().slice(0, 16);
}

function renderHallOptions() {
  hallIdSelect.innerHTML = halls
    .map(hall => `<option value="${hall.id}">${hall.name} (${hall.capacity} seats)</option>`)
    .join('');
}

function renderTargetSessionOptions(currentSessionId = null) {
  targetSessionIdSelect.innerHTML = sessions
    .filter(session => session.id !== currentSessionId)
    .map(session => `
      <option value="${session.id}">
        #${session.id} - ${session.movie_title} - ${formatDateTime(session.start_datetime)} - ${session.hall_name}
      </option>
    `)
    .join('');
}

function renderSessions() {
  sessionsTableBody.innerHTML = '';

  for (const session of sessions) {
    const tr = document.createElement('tr');

    tr.innerHTML = `
      <td>${session.id}</td>
      <td>${session.movie_title}</td>
      <td>${formatDateTime(session.start_datetime)}</td>
      <td>${session.duration_minutes} min</td>
      <td>${session.hall_name}</td>
      <td>${session.hall_capacity}</td>
      <td>
        <div class="action-buttons">
          <button class="success" data-action="view-bookings" data-id="${session.id}">Bookings</button>
          <button data-action="edit-session" data-id="${session.id}">Edit</button>
          <button class="danger" data-action="delete-session" data-id="${session.id}">Delete</button>
        </div>
      </td>
    `;

    sessionsTableBody.appendChild(tr);
  }
}

function renderBookings(bookings) {
  bookingsTableBody.innerHTML = '';

  for (const booking of bookings) {
    const tr = document.createElement('tr');

    tr.innerHTML = `
      <td>${booking.id}</td>
      <td>${booking.full_name}</td>
      <td>${booking.tickets_count}</td>
      <td>${booking.session_id}</td>
      <td>
        <div class="action-buttons">
          <button data-action="edit-booking" data-id="${booking.id}">Edit</button>
          <button data-action="move-booking" data-id="${booking.id}">Move</button>
          <button class="danger" data-action="delete-booking" data-id="${booking.id}">Delete</button>
        </div>
      </td>
    `;

    bookingsTableBody.appendChild(tr);
  }
}

async function loadHalls() {
  halls = await request('/api/halls');
  renderHallOptions();
}

async function loadSessions() {
  sessions = await request('/api/sessions');
  renderSessions();
}

async function loadBookings(sessionId) {
  const bookings = await request(`/api/sessions/${sessionId}/bookings`);
  renderBookings(bookings);
}

function openCreateSessionModal() {
  sessionModalTitle.textContent = 'Add Session';
  sessionForm.reset();
  sessionIdInput.value = '';
  if (halls.length > 0) {
    hallIdSelect.value = String(halls[0].id);
  }
  sessionModal.classList.remove('hidden');
}

function closeSessionModal() {
  sessionModal.classList.add('hidden');
}

function openCreateBookingModal() {
  if (!selectedSessionId) return;

  bookingModalTitle.textContent = 'Add Booking';
  bookingForm.reset();
  bookingIdInput.value = '';
  bookingModal.classList.remove('hidden');
}

function closeBookingModal() {
  bookingModal.classList.add('hidden');
}

function closeMoveBookingModal() {
  moveBookingModal.classList.add('hidden');
}

function setSelectedSession(session) {
  selectedSessionId = session.id;
  selectedSessionLabel.textContent = `Selected session: #${session.id} - ${session.movie_title}`;
  openCreateBookingBtn.disabled = false;
  loadBookings(session.id);
}

async function onSessionFormSubmit(event) {
  event.preventDefault();

  const payload = {
    movieTitle: movieTitleInput.value.trim(),
    startDateTime: startDateTimeInput.value,
    durationMinutes: Number(durationMinutesInput.value),
    hallId: Number(hallIdSelect.value)
  };

  try {
    const id = sessionIdInput.value;

    if (id) {
      await request(`/api/sessions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      alert('Session updated successfully');
    } else {
      await request('/api/sessions', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      alert('Session created successfully');
    }

    closeSessionModal();
    await loadSessions();

    if (selectedSessionId) {
      const selected = sessions.find(s => s.id === Number(selectedSessionId));
      if (selected) {
        setSelectedSession(selected);
      }
    }
  } catch (error) {
    showError(error);
  }
}

async function onBookingFormSubmit(event) {
  event.preventDefault();

  if (!selectedSessionId) return;

  const payload = {
    fullName: bookingFullNameInput.value.trim(),
    ticketsCount: Number(bookingTicketsCountInput.value)
  };

  try {
    const id = bookingIdInput.value;

    if (id) {
      await request(`/api/bookings/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      alert('Booking updated successfully');
    } else {
      await request(`/api/sessions/${selectedSessionId}/bookings`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      alert('Booking saved successfully');
    }

    closeBookingModal();
    await loadBookings(selectedSessionId);
  } catch (error) {
    showError(error);
  }
}

async function onMoveBookingFormSubmit(event) {
  event.preventDefault();

  const bookingId = Number(moveBookingIdInput.value);
  const targetSessionId = Number(targetSessionIdSelect.value);

  try {
    await request(`/api/bookings/${bookingId}/move`, {
      method: 'POST',
      body: JSON.stringify({ targetSessionId })
    });

    alert('Booking moved successfully');
    closeMoveBookingModal();
    await loadBookings(selectedSessionId);
    await loadSessions();
  } catch (error) {
    showError(error);
  }
}

sessionsTableBody.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  const action = button.dataset.action;
  const id = Number(button.dataset.id);
  const session = sessions.find(s => s.id === id);

  if (!session) return;

  if (action === 'view-bookings') {
    setSelectedSession(session);
    return;
  }

  if (action === 'edit-session') {
    sessionModalTitle.textContent = 'Edit Session';
    sessionIdInput.value = session.id;
    movieTitleInput.value = session.movie_title;
    startDateTimeInput.value = toDateTimeLocalValue(session.start_datetime);
    durationMinutesInput.value = session.duration_minutes;
    hallIdSelect.value = String(session.hall_id);
    sessionModal.classList.remove('hidden');
    return;
  }

  if (action === 'delete-session') {
    const confirmed = confirm(`Delete session #${session.id}?`);
    if (!confirmed) return;

    try {
      await request(`/api/sessions/${session.id}`, { method: 'DELETE' });
      alert('Session deleted successfully');

      if (selectedSessionId === session.id) {
        selectedSessionId = null;
        selectedSessionLabel.textContent = 'No session selected';
        openCreateBookingBtn.disabled = true;
        renderBookings([]);
      }

      await loadSessions();
    } catch (error) {
      showError(error);
    }
  }
});

bookingsTableBody.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  const action = button.dataset.action;
  const bookingId = Number(button.dataset.id);

  try {
    const bookings = await request(`/api/sessions/${selectedSessionId}/bookings`);
    const booking = bookings.find(b => b.id === bookingId);

    if (!booking) return;

    if (action === 'edit-booking') {
      bookingModalTitle.textContent = 'Edit Booking';
      bookingIdInput.value = booking.id;
      bookingFullNameInput.value = booking.full_name;
      bookingTicketsCountInput.value = booking.tickets_count;
      bookingModal.classList.remove('hidden');
      return;
    }

    if (action === 'delete-booking') {
      const confirmed = confirm(`Delete booking #${booking.id}?`);
      if (!confirmed) return;

      await request(`/api/bookings/${booking.id}`, { method: 'DELETE' });
      alert('Booking deleted successfully');
      await loadBookings(selectedSessionId);
      return;
    }

    if (action === 'move-booking') {
      moveBookingIdInput.value = booking.id;
      renderTargetSessionOptions(booking.session_id);
      moveBookingModal.classList.remove('hidden');
    }
  } catch (error) {
    showError(error);
  }
});

async function init() {
  try {
    await loadHalls();
    await loadSessions();
  } catch (error) {
    showError(error);
  }
}

init();