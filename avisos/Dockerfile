# chat-avisos — avisos Web Push do Stratechna Chat (PWA). Ver avisos.py.
FROM python:3.12-slim
RUN useradd -r -u 10001 avisos && mkdir /dados && chown avisos /dados
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY avisos.py .
USER avisos
ENV DADOS=/dados PORTA=8080 PYTHONUNBUFFERED=1
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD python3 -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8080/saude',timeout=3)"
CMD ["python3", "avisos.py"]
