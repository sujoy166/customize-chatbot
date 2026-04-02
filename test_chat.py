import requests
import json
import time

# Create test account
email = 'chattest_' + str(int(time.time())) + '@example.com'
signup_data = {'email': email, 'password': 'Pass123!'}
signup_resp = requests.post('http://localhost:8081/auth/signup', json=signup_data)
token = signup_resp.json()['data']['token']
print(f'[✓] Created test account: {email}')

headers = {'Authorization': f'Bearer {token}'}

# Get available models
models_resp = requests.get('http://localhost:8082/agents/models')
models = models_resp.json()['data']
selected_model = models[0]['value']
print(f'[✓] Available models: {len(models)}')
print(f'    Using model: {models[0]["label"]}')

# Create an agent with the first available model
agent_data = {
    'name': 'Test Chat Bot',
    'system_prompt': 'You are a helpful assistant. Keep responses brief and friendly.',
    'temperature': 0.7,
    'model': selected_model
}
agent_resp = requests.post('http://localhost:8082/agents', json=agent_data, headers=headers)
agent = agent_resp.json()['data']['agent']
print(f'[✓] Created agent: {agent["name"]} (ID: {agent["id"][:8]}...)')
print(f'    Model: {agent["model"]}')

# Send a test message
chat_data = {
    'agentId': agent['id'],
    'message': 'Hello! Can you introduce yourself briefly?',
    'conversationId': None
}
print(f'\n[*] Sending test message to chat endpoint...')
chat_resp = requests.post('http://localhost:8083/chat', json=chat_data)
result = chat_resp.json()['data']
print(f'\n[✓] Chat Response:')
print(f'    User: {chat_data["message"]}')
print(f'    Bot:  {result["reply"]}')
print(f'\n[✓] Chat is working perfectly!')
