// Users Management Module
const users = [
    { id: 1, name: 'Alice', email: 'alice@example.com' },
    { id: 2, name: 'Bob', email: 'bob@example.com' },
    { id: 3, name: 'Charlie', email: 'charlie@example.com' },
    { id: 4, name: 'Diana', email: 'diana@example.com' }
];

function getUsers() {
    return users;
}

function getUserById(id) {
    return users.find(user => user.id === id);
}

function addUser(name, email) {
    const newUser = {
        id: users.length + 1,
        name,
        email
    };
    users.push(newUser);
    return newUser;
}

module.exports = {
    getUsers,
    getUserById,
    addUser
};
