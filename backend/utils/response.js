export const ok = (res, data = {}, message = 'OK', status = 200) =>
  res.status(status).json({ success: true, data, message });

export const fail = (res, status, error, message) =>
  res.status(status).json({ success: false, error, message });
