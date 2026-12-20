"""Loopback-only Google GNM Edge landmark inference for the local studio."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import numpy as np
from gnm.prediction.models import catalog
from gnm.prediction.predictors import landmarks
from gnm.prediction.predictors.core import region_of_interest
from gnm.shape import gnm_numpy

model = landmarks.LandmarkModel.from_remote(
    version=gnm_numpy.GNMMajorVersion.V4,
    variant=gnm_numpy.GNMVariant.HEAD,
    preset=catalog.LandmarkModelPreset.EDGE_XXS,
)
size = 448
roi = region_of_interest.ROI.from_image(
    np.zeros((size, size, 3), dtype=np.uint8), model.roi_size
)


def predict(rgba):
    rgb = np.frombuffer(rgba, np.uint8).reshape(size, size, 4)[:, :, :3].copy()
    result = model.predict_from_image(rgb, roi=roi)
    xy = result.image_coordinates[0]
    sigma = result.image_sigmas[0].max(axis=-1, keepdims=True)
    return np.hstack((xy, sigma)).astype('<f4').tobytes()


class Handler(BaseHTTPRequestHandler):
    def log_request(self, *args):
        pass

    def do_POST(self):
        if (self.path != '/landmarks' or
                self.headers.get('Origin') not in ('http://127.0.0.1:5193', 'http://127.0.0.1:5194')):
            return self.send_error(403)
        length = size * size * 4
        if self.headers.get('Content-Length') != str(length):
            return self.send_error(400)
        self.connection.settimeout(1)
        raw = self.rfile.read(length)
        if len(raw) != length:
            return self.send_error(400)
        data = predict(raw)
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', self.headers['Origin'])
        self.send_header('Content-Type', 'application/octet-stream')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == '__main__':
    predict(bytes(size * size * 4))
    with HTTPServer(('127.0.0.1', 5195), Handler) as server:
        print('GNM ready at http://127.0.0.1:5195', flush=True)
        server.serve_forever()
