const postsCollection = require('../db').db().collection('posts');
const followsCollection = require('../db').db().collection('follows');
const ObjectId = require('mongodb').ObjectId;
const sanitizeHTML = require('sanitize-html');

let Post = function (data, userid, requestedPostId) {
    this.data = data;
    this.errors = [];
    this.userid = userid;
    this.requestedPostId = requestedPostId;
}

Post.prototype.cleanUp = function () {
    if (!this.userid) throw new Error("No user ID provided for post author");

    if (typeof this.data.title !== "string") this.data.title = "";
    if (typeof this.data.body !== "string") this.data.body = "";

    this.data = {
        title: sanitizeHTML(this.data.title.trim(), { allowedTags: [], allowedAttributes: [] }),
        body: sanitizeHTML(this.data.body.trim(), { allowedTags: [], allowedAttributes: [] }),
        createdDate: new Date(),
        author: new ObjectId(this.userid)
    }
}

Post.prototype.validate = function () {
    if (this.data.title === "") this.errors.push("You must provide a title");
    if (this.data.body === "") this.errors.push("You must provide post content");
}

Post.prototype.create = function () {
    return new Promise((resolve, reject) => {
        this.cleanUp();
        this.validate();
        if (!this.errors.length) {
            postsCollection.insertOne(this.data).then(info => resolve(info.insertedId))
                .catch(() => {
                    this.errors.push("Please try again later.");
                    reject(this.errors);
                });
        } else {
            reject(this.errors);
        }
    });
}

// ======================= Safe aggregation query =======================
Post.reusablePostQuery = function (uniqueOperations, visitorId = null, finalOperations = []) {
    return new Promise(async (resolve, reject) => {
        try {
            let aggOperations = uniqueOperations.concat([
                { $lookup: { from: "users", localField: "author", foreignField: "_id", as: "authorDocument" } },
                {
                    $project: {
                        title: 1,
                        body: 1,
                        createdDate: 1,
                        author: { $arrayElemAt: ["$authorDocument", 0] }
                    }
                }
            ]).concat(finalOperations);

            let posts = await postsCollection.aggregate(aggOperations).toArray();
            const visitorObjectId = visitorId ? new ObjectId(visitorId) : null;

            posts = posts.map(post => {
                // Preserve post._id for links
                const postId = post._id;

                // Preserve author's _id for ownership checks
                const authorId = post.author && post.author._id ? post.author._id : null;

                // Determine if current visitor owns this post
                post.isVisitorOwner = visitorObjectId && authorId ? authorId.equals(visitorObjectId) : false;

                // Keep only username for author display, but keep _id for checks
                post.author = post.author
                    ? { _id: post.author._id, username: post.author.username }
                    : { _id: null, username: "unknown" };

                post._id = postId;
                return post;
            });

            resolve(posts);
        } catch (err) {
            reject(err);
        }
    });
}

// ======================= Find single post safely =======================
Post.findSingleById = function (id, visitorId = null) {
    return new Promise(async (resolve, reject) => {
        try {
            if (typeof id !== "string" || !ObjectId.isValid(id)) return reject();

            let posts = await Post.reusablePostQuery([
                { $match: { _id: new ObjectId(id) } }
            ], visitorId);

            if (posts.length) resolve(posts[0]);
            else reject();
        } catch {
            reject();
        }
    });
}

// ======================= Remaining functions =======================
Post.findByAuthorId = function (authorId) {
    return Post.reusablePostQuery([
        { $match: { author: new ObjectId(authorId) } },
        { $sort: { createdDate: -1 } }
    ]);
}

Post.delete = function (postIdToDelete, currentUserId) {
    return new Promise(async (resolve, reject) => {
        try {
            let post = await Post.findSingleById(postIdToDelete, currentUserId);
            if (post.isVisitorOwner) {
                await postsCollection.deleteOne({ _id: new ObjectId(postIdToDelete) });
                resolve();
            } else reject();
        } catch {
            reject();
        }
    });
}

Post.prototype.update = function () {
    return new Promise(async (resolve, reject) => {
        try {
            let post = await Post.findSingleById(this.requestedPostId, this.userid)
            if (post.isVisitorOwner) {
                // actually update the db
                let status = await this.actuallyUpdate()
                resolve(status)
            } else {
                reject()
            }
        } catch {
            reject()
        }
    })
}

Post.prototype.actuallyUpdate = function () {
    return new Promise(async (resolve, reject) => {
        this.cleanUp()
        this.validate()
        if (!this.errors.length) {
            await postsCollection.findOneAndUpdate({ _id: new ObjectId(this.requestedPostId) }, { $set: { title: this.data.title, body: this.data.body } })
            resolve("success")
        } else {
            resolve("failure")
        }
    })
}

Post.countPostsByAuthor = function (id) {
    return postsCollection.countDocuments({ author: new ObjectId(id) });
}

Post.getFeed = async function (id) {
    let followedUsers = await followsCollection.find({ authorId: new ObjectId(id) }).toArray();
    followedUsers = followedUsers.map(f => new ObjectId(f.followedId));

    return Post.reusablePostQuery([
        { $match: { author: { $in: followedUsers } } },
        { $sort: { createdDate: -1 } }
    ]);
}

Post.search = function (searchTerm) {
    return Post.reusablePostQuery([
        { $match: { $text: { $search: searchTerm } } }
    ], null, [{ $sort: { score: { $meta: "textScore" } } }]);
}

module.exports = Post;
